from __future__ import annotations

import asyncio
import json
import logging
import os
from collections.abc import AsyncIterator, Sequence

from app.ai_marking import mark_with_ai
from app.answer_extractor import extract_answers
from app.answer_slicer import answers_from_slices_when_ready, merge_sliced_answers, slice_answer_sheet
from app.marking_plan import clear_marking_plan_cache
from app.ocr import clear_ocr_cache, ocr_files
from app.question_answer_mapper import map_questions_to_answers
from app.schemas import (
    BatchMarkResult,
    BatchResultEvent,
    CandidateMarkResult,
    CandidateResultEvent,
    ErrorEvent,
    ExtractedSummary,
    FinalPerQuestionResult,
    ItemResultEvent,
    QuestionMarkingPlan,
    QuestionOnlySetup,
    StageEvent,
    UploadFileMeta,
)
from app.stream_utils import heartbeat_while
from app.utils import normalize_question_number, prepare_answer_sheet_ocr_for_extraction, validate_question_only_setup

logger = logging.getLogger(__name__)

MARKING_CONCURRENCY = max(1, int(os.getenv("MARKING_CONCURRENCY", "5")))


def _prepare_fresh_grading_run() -> None:
    """Ensure each grading run does not reuse in-process OCR or plan caches."""
    clear_ocr_cache()
    clear_marking_plan_cache()


def _marking_plans_by_number(setup: QuestionOnlySetup) -> dict[str, QuestionMarkingPlan]:
    plans: dict[str, QuestionMarkingPlan] = {}
    for plan in setup.markingPlans:
        plans[normalize_question_number(plan.questionNumber)] = plan
    return plans


def _emit(event) -> str:
    return json.dumps(event.model_dump(), ensure_ascii=False) + "\n"


async def _extract_answers(
    answer_sheet_ocr: str,
    questions: list,
) -> tuple[list, dict[str, str]]:
    cleaned = prepare_answer_sheet_ocr_for_extraction(answer_sheet_ocr)
    slices = slice_answer_sheet(cleaned, questions)
    slice_items = answers_from_slices_when_ready(slices, questions)
    if slice_items is not None:
        return merge_sliced_answers(slice_items, slices), slices

    answers_result = await extract_answers(cleaned, questions)
    merged = merge_sliced_answers(answers_result.items, slices)
    return merged, slices


async def run_homework_ocr_stage(
    answer_sheet_files: Sequence[UploadFileMeta],
) -> str:
    _prepare_fresh_grading_run()
    _, answer_sheet_ocr = await ocr_files(answer_sheet_files, document_type="answer_sheet")
    return answer_sheet_ocr.text


async def run_homework_extract_stage(
    setup: QuestionOnlySetup,
    ocr_text: str,
) -> tuple[list, dict[str, str]]:
    return await _extract_answers(ocr_text, setup.questions)


async def run_homework_mark_stage(
    setup: QuestionOnlySetup,
    answers: list,
    slices: dict[str, str],
    candidate_id: str,
    candidate_name: str,
) -> AsyncIterator[str]:
    _prepare_fresh_grading_run()
    matched_items = map_questions_to_answers(setup, answers, slices)
    plans_by_number = _marking_plans_by_number(setup)

    yield _emit(
        StageEvent(
            node="mark_answers",
            stage=f"AI marking {len(matched_items)} question(s) for {candidate_name}…",
        )
    )

    semaphore = asyncio.Semaphore(MARKING_CONCURRENCY)
    tasks = [
        asyncio.create_task(_mark_one(item, semaphore, plans_by_number))
        for item in matched_items
    ]

    final_items: list[FinalPerQuestionResult | None] = [None] * len(matched_items)
    for completed in asyncio.as_completed(tasks):
        result = await completed
        final_items[result.index] = result
        yield _emit(ItemResultEvent(data=result))

    ordered_items = [item for item in final_items if item is not None]
    total_awarded = sum(item.marking.awardedMarks for item in ordered_items)
    total_possible = sum(item.marking.totalMarks for item in ordered_items)

    candidate_result = CandidateMarkResult(
        candidateId=candidate_id,
        candidateName=candidate_name,
        totalAwarded=total_awarded,
        totalPossible=total_possible,
        items=ordered_items,
    )
    yield _emit(CandidateResultEvent(data=candidate_result))


def _to_item_result(item, marking) -> FinalPerQuestionResult:
    return FinalPerQuestionResult(
        index=item.index,
        questionNumber=item.questionNumber,
        question=item.question,
        extracted=ExtractedSummary(
            studentWork=item.studentWork,
            studentAnswer=item.studentAnswer,
            hasStudentWork=item.hasStudentWork,
            extractionConfidence=item.extractionConfidence,
        ),
        marking=marking,
        message=marking.overallFeedback,
        ocrSliceFallback=item.ocrSliceText,
    )


async def _mark_one(
    item,
    semaphore: asyncio.Semaphore,
    plans_by_number: dict[str, QuestionMarkingPlan] | None = None,
) -> FinalPerQuestionResult:
    async with semaphore:
        plan = (plans_by_number or {}).get(normalize_question_number(item.questionNumber))
        marking = await mark_with_ai(item, plan)
    return _to_item_result(item, marking)


async def run_candidate_marking_stream(
    setup: QuestionOnlySetup,
    answer_sheet_files: Sequence[UploadFileMeta],
    candidate_id: str,
    candidate_name: str,
) -> AsyncIterator[str]:
    validate_question_only_setup(setup)
    _prepare_fresh_grading_run()

    yield _emit(
        StageEvent(
            node="ocr_answer_sheet",
            stage=f"OCR answer sheet for {candidate_name}…",
        )
    )
    async for heartbeat in heartbeat_while(
        ocr_files(answer_sheet_files, document_type="answer_sheet"),
        message=f"OCR answer sheet for {candidate_name}…",
    ):
        if isinstance(heartbeat, str):
            yield heartbeat
        else:
            _, answer_sheet_ocr = heartbeat

    yield _emit(
        StageEvent(
            node="extract_answers",
            stage=f"Splitting answers for {candidate_name}…",
        )
    )
    async for heartbeat in heartbeat_while(
        _extract_answers(answer_sheet_ocr.text, setup.questions),
        message=f"Splitting answers for {candidate_name}…",
    ):
        if isinstance(heartbeat, str):
            yield heartbeat
        else:
            answers, slices = heartbeat

    yield _emit(
        StageEvent(
            node="map_answers",
            stage=f"Mapping questions to answers for {candidate_name}…",
        )
    )
    matched_items = map_questions_to_answers(setup, answers, slices)
    plans_by_number = _marking_plans_by_number(setup)

    yield _emit(
        StageEvent(
            node="mark_answers",
            stage=f"AI marking {len(matched_items)} question(s) for {candidate_name}…",
        )
    )

    semaphore = asyncio.Semaphore(MARKING_CONCURRENCY)
    tasks = [
        asyncio.create_task(_mark_one(item, semaphore, plans_by_number))
        for item in matched_items
    ]

    final_items: list[FinalPerQuestionResult | None] = [None] * len(matched_items)
    for completed in asyncio.as_completed(tasks):
        result = await completed
        final_items[result.index] = result
        yield _emit(ItemResultEvent(data=result))

    ordered_items = [item for item in final_items if item is not None]
    total_awarded = sum(item.marking.awardedMarks for item in ordered_items)
    total_possible = sum(item.marking.totalMarks for item in ordered_items)

    candidate_result = CandidateMarkResult(
        candidateId=candidate_id,
        candidateName=candidate_name,
        totalAwarded=total_awarded,
        totalPossible=total_possible,
        items=ordered_items,
    )
    yield _emit(CandidateResultEvent(data=candidate_result))


async def run_mark_candidates_stream(
    setup: QuestionOnlySetup,
    candidate_tuples: list[tuple[str, str, list[UploadFileMeta]]],
) -> AsyncIterator[str]:
    results: list[CandidateMarkResult] = []
    for candidate_id, candidate_name, answer_files in candidate_tuples:
        candidate_result: CandidateMarkResult | None = None
        async for line in run_candidate_marking_stream(
            setup,
            answer_files,
            candidate_id,
            candidate_name,
        ):
            if line.strip():
                event = json.loads(line)
                if event.get("type") == "candidate_result":
                    candidate_result = CandidateMarkResult.model_validate(event["data"])
                elif event.get("type") == "error":
                    yield line
                    return
            yield line
        if candidate_result:
            results.append(candidate_result)

    yield _emit(BatchResultEvent(data=BatchMarkResult(candidates=results)))
