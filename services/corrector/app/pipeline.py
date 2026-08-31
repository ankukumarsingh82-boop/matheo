from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from typing import Any

from app.ai_marking import mark_with_ai
from app.answer_extractor import extract_answers
from app.answer_slicer import build_slice_hints, slice_answer_sheet
from app.concurrency_limits import clamp_int
from app.extraction_validator import apply_grounding_and_merge, ensure_coverage
from app.ocr import ocr_files, question_stems_for_ocr, OcrProgressCallback
from app.question_answer_mapper import map_questions_to_answers
from app.schemas import (
    BatchMarkResult,
    BatchResultEvent,
    CandidateMarkResult,
    CandidateResultEvent,
    ErrorEvent,
    ExtractedQuestion,
    ExtractedSummary,
    FinalPerQuestionResult,
    HomeworkOcrResultPayload,
    ItemResultEvent,
    MappingEvent,
    MappingItem,
    OcrResultEvent,
    QuestionOnlySetup,
    StageEvent,
    UploadFileMeta,
)
from app.stream_utils import emit_heartbeat, heartbeat_while
from app.utils import (
    normalize_question_number,
    prepare_answer_sheet_ocr_for_extraction,
    validate_question_only_setup,
)

logger = logging.getLogger(__name__)

MARKING_CONCURRENCY = clamp_int("MARKING_CONCURRENCY", default=24, lo=1, hi=32)


@dataclass(frozen=True)
class HomeworkOcrStageResult:
    """Tagged answer-sheet OCR plus the stems that filled the prompt."""

    text: str
    latex: str
    rawText: str
    stems: list[dict[str, Any]]


def _emit(event) -> str:
    return json.dumps(event.model_dump(), ensure_ascii=False) + "\n"


async def _extract_answers(
    answer_sheet_ocr: str,
    questions: list,
    subject: str | None = None,
) -> tuple[list, dict[str, str], dict[str, object], str, str]:
    """Always-LLM extraction with slicer anchors and deterministic validators.

    The regex slicer no longer short-circuits the LLM: its output is passed to
    the extract prompt as anchors, then used for grounding fallback in the merge.

    Returns (items, slices, telemetry, cleaned_ocr, slice_hints).
    """
    cleaned = prepare_answer_sheet_ocr_for_extraction(answer_sheet_ocr)
    slices = slice_answer_sheet(cleaned, questions)
    hints = build_slice_hints(slices)

    answers_result = await extract_answers(
        cleaned,
        questions,
        slice_hints=hints,
        answer_slices=slices,
        subject=subject,
    )
    logger.info("extract stage: coverage check (%s items)", len(answers_result.items))
    items, retried = await ensure_coverage(
        answers_result.items, cleaned, questions, subject=subject
    )
    logger.info("extract stage: grounding merge (retried=%s)", retried)
    merged, grounding_failures = apply_grounding_and_merge(items, slices, cleaned, questions)
    logger.info(
        "extract stage: complete (grounding_failures=%s, items=%s)",
        grounding_failures,
        len(merged),
    )

    keys = [normalize_question_number(q.questionNumber) for q in questions]
    covered = sum(1 for key in keys if slices.get(key, "").strip())
    telemetry: dict[str, object] = {
        "extractionPath": "llm_retry" if retried else "llm",
        "sliceCoverage": round(covered / len(keys), 3) if keys else 0.0,
        "groundingFailures": grounding_failures,
    }
    return merged, slices, telemetry, cleaned, hints


def _mapping_items_from_matched(matched_items: list) -> list[MappingItem]:
    return [
        MappingItem(
            questionNumber=item.questionNumber,
            matchedBy=item.matchedBy,
            extractionConfidence=item.extractionConfidence,
            hasStudentWork=bool(item.hasStudentWork),
            noAttempt=bool(item.noAttempt),
            studentWork=item.studentWork,
            studentAnswer=item.studentAnswer,
            ocrSliceText=item.ocrSliceText,
        )
        for item in matched_items
    ]


async def run_homework_ocr_stage(
    answer_sheet_files: Sequence[UploadFileMeta],
    questions: Sequence[ExtractedQuestion | dict] | None = None,
    on_progress: OcrProgressCallback | None = None,
    subject: str | None = None,
) -> HomeworkOcrStageResult:
    stems = question_stems_for_ocr(questions)
    _, answer_sheet_ocr = await ocr_files(
        answer_sheet_files,
        document_type="answer_sheet",
        question_stems=stems,
        on_progress=on_progress,
        subject=subject,
    )
    return HomeworkOcrStageResult(
        text=answer_sheet_ocr.text,
        latex=answer_sheet_ocr.latex or "",
        rawText=answer_sheet_ocr.rawText or answer_sheet_ocr.text,
        stems=stems,
    )


def _ocr_progress_stage(done: int, total: int) -> str:
    if total <= 0:
        return "Preparing your answer sheet for OCR…"
    return f"Reading your answer sheet (OCR)… {done}/{total}"


async def run_homework_ocr_stage_stream(
    answer_sheet_files: Sequence[UploadFileMeta],
    questions: Sequence[ExtractedQuestion | dict] | None = None,
    subject: str | None = None,
) -> AsyncIterator[str]:
    """NDJSON progress so Nest/Azure keep the homework OCR hop alive."""
    yield _emit(
        StageEvent(
            node="ocr_answer_sheet",
            stage="Preparing your answer sheet for OCR…",
        )
    )

    queue: asyncio.Queue[tuple[str, object]] = asyncio.Queue()

    async def on_progress(done: int, total: int, _filename: str) -> None:
        await queue.put(
            (
                "progress",
                emit_heartbeat(_ocr_progress_stage(done, total), node="ocr_answer_sheet"),
            )
        )

    async def worker() -> None:
        try:
            result = await run_homework_ocr_stage(
                answer_sheet_files,
                questions=questions,
                on_progress=on_progress,
                subject=subject,
            )
            await queue.put(("result", result))
        except Exception as exc:  # noqa: BLE001 — stream error event to the client
            await queue.put(("error", exc))
        finally:
            await queue.put(("done", None))

    task = asyncio.create_task(worker())
    try:
        while True:
            try:
                kind, payload = await asyncio.wait_for(queue.get(), timeout=5.0)
            except TimeoutError:
                yield emit_heartbeat(
                    "Reading your answer sheet (OCR)…",
                    node="ocr_answer_sheet",
                )
                continue
            if kind == "done":
                break
            if kind == "progress":
                yield str(payload)
            elif kind == "result":
                result = payload
                if not isinstance(result, HomeworkOcrStageResult):
                    raise TypeError("homework OCR stream expected HomeworkOcrStageResult")
                yield _emit(
                    OcrResultEvent(
                        data=HomeworkOcrResultPayload(
                            text=result.text,
                            latex=result.latex,
                            rawText=result.rawText,
                            stems=result.stems,
                        )
                    )
                )
            elif kind == "error":
                if isinstance(payload, BaseException):
                    raise payload
                raise RuntimeError(str(payload))
        await task
    except Exception:
        if not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        raise


async def run_homework_extract_stage(
    setup: QuestionOnlySetup,
    ocr_text: str,
) -> tuple[list, dict[str, str], dict[str, object], str, str]:
    return await _extract_answers(ocr_text, setup.questions, subject=setup.subject)


async def run_homework_mark_stage(
    setup: QuestionOnlySetup,
    answers: list,
    slices: dict[str, str],
    candidate_id: str,
    candidate_name: str,
) -> AsyncIterator[str]:
    matched_items = map_questions_to_answers(setup, answers, slices)

    yield _emit(MappingEvent(data=_mapping_items_from_matched(matched_items)))

    yield _emit(
        StageEvent(
            node="mark_answers",
            stage=f"AI marking {len(matched_items)} question(s) for {candidate_name}…",
        )
    )

    semaphore = asyncio.Semaphore(MARKING_CONCURRENCY)
    tasks = [
        asyncio.create_task(_mark_one(item, semaphore))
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


def _to_item_result(item, marking, rendered_prompt: str | None = None) -> FinalPerQuestionResult:
    return FinalPerQuestionResult(
        index=item.index,
        questionNumber=item.questionNumber,
        question=item.question,
        extracted=ExtractedSummary(
            studentWork=item.studentWork,
            studentAnswer=item.studentAnswer,
            hasStudentWork=item.hasStudentWork,
            extractionConfidence=item.extractionConfidence,
            matchedBy=item.matchedBy,
        ),
        marking=marking,
        message=marking.overallFeedback,
        ocrSliceFallback=item.ocrSliceText,
        renderedPrompt=rendered_prompt,
    )


async def _mark_one(
    item,
    semaphore: asyncio.Semaphore,
) -> FinalPerQuestionResult:
    async with semaphore:
        marked = await mark_with_ai(item)
    return _to_item_result(item, marked.result, marked.rendered_prompt)


async def run_candidate_marking_stream(
    setup: QuestionOnlySetup,
    answer_sheet_files: Sequence[UploadFileMeta],
    candidate_id: str,
    candidate_name: str,
) -> AsyncIterator[str]:
    validate_question_only_setup(setup)

    yield _emit(
        StageEvent(
            node="ocr_answer_sheet",
            stage=f"OCR answer sheet for {candidate_name}…",
        )
    )
    stems = question_stems_for_ocr(setup.questions)
    async for heartbeat in heartbeat_while(
        ocr_files(
            answer_sheet_files,
            document_type="answer_sheet",
            question_stems=stems,
            subject=setup.subject,
        ),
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
        _extract_answers(answer_sheet_ocr.text, setup.questions, subject=setup.subject),
        message=f"Splitting answers for {candidate_name}…",
    ):
        if isinstance(heartbeat, str):
            yield heartbeat
        else:
            answers, slices, _extract_telemetry, _cleaned, _hints = heartbeat

    yield _emit(
        StageEvent(
            node="map_answers",
            stage=f"Mapping questions to answers for {candidate_name}…",
        )
    )
    matched_items = map_questions_to_answers(setup, answers, slices)

    yield _emit(MappingEvent(data=_mapping_items_from_matched(matched_items)))

    yield _emit(
        StageEvent(
            node="mark_answers",
            stage=f"AI marking {len(matched_items)} question(s) for {candidate_name}…",
        )
    )

    semaphore = asyncio.Semaphore(MARKING_CONCURRENCY)
    tasks = [
        asyncio.create_task(_mark_one(item, semaphore))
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
