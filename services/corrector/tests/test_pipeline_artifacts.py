"""HITL pipeline artifact emissions: extract extras + mapping event."""

from __future__ import annotations

import asyncio
import json
from unittest.mock import AsyncMock, patch

from app.pipeline import run_homework_extract_stage, run_homework_mark_stage
from app.schemas import (
    AnswerExtractResult,
    ExtractedQuestion,
    ExtractedStudentAnswer,
    MatchedQuestionAnswer,
    QuestionMarks,
    QuestionOnlySetup,
)


def _setup() -> QuestionOnlySetup:
    return QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="1",
                questionLabel="Q1",
                question="Solve x + 1 = 2",
                confidence=1.0,
            )
        ],
        marks=[QuestionMarks(questionNumber="1", maxMarks=1)],
    )


def test_extract_stage_returns_cleaned_ocr_and_slice_hints():
    setup = _setup()

    async def fake_extract(*_args, **_kwargs):
        return AnswerExtractResult(
            items=[
                ExtractedStudentAnswer(
                    questionNumber="1",
                    questionLabel="Q1",
                    question="Solve x + 1 = 2",
                    studentWork="x=1",
                    studentAnswer="1",
                    hasStudentWork=True,
                    confidence=0.9,
                )
            ]
        )

    with (
        patch(
            "app.pipeline.prepare_answer_sheet_ocr_for_extraction",
            return_value="CLEANED OCR TEXT",
        ),
        patch(
            "app.pipeline.slice_answer_sheet",
            return_value={"1": "slice for q1"},
        ),
        patch("app.pipeline.build_slice_hints", return_value="HINT Q1"),
        patch("app.pipeline.extract_answers", new=AsyncMock(side_effect=fake_extract)),
        patch(
            "app.pipeline.ensure_coverage",
            new=AsyncMock(side_effect=lambda items, *_a, **_k: (items, False)),
        ),
        patch(
            "app.pipeline.apply_grounding_and_merge",
            side_effect=lambda items, *_a, **_k: (items, 0),
        ),
    ):
        items, slices, telemetry, cleaned, hints = asyncio.run(
            run_homework_extract_stage(setup, "raw ocr")
        )

    assert cleaned == "CLEANED OCR TEXT"
    assert hints == "HINT Q1"
    assert slices == {"1": "slice for q1"}
    assert items[0].questionNumber == "1"
    assert telemetry["extractionPath"] == "llm"


def test_mark_stage_emits_mapping_event_before_item_results():
    setup = _setup()
    answers = [
        ExtractedStudentAnswer(
            questionNumber="1",
            questionLabel="Q1",
            question="Solve x + 1 = 2",
            studentWork="x=1",
            studentAnswer="1",
            hasStudentWork=True,
            confidence=0.9,
        )
    ]
    matched = [
        MatchedQuestionAnswer(
            index=0,
            questionNumber="1",
            questionLabel="Q1",
            question="Solve x + 1 = 2",
            maxMarks=1.0,
            studentWork="x=1",
            studentAnswer="1",
            hasStudentWork=True,
            extractionConfidence=0.9,
            ocrSliceText="slice for q1",
            noAttempt=False,
            matchedBy="number",
        )
    ]

    async def fake_mark(_item):
        from app.ai_marking import MarkWithPrompt
        from app.schemas import AiMarkingResult

        return MarkWithPrompt(
            result=AiMarkingResult(
                awardedMarks=1,
                totalMarks=1,
                overallFeedback="ok",
                markingRationale="ok",
            ),
            rendered_prompt="PROMPT",
        )

    async def collect():
        events = []
        async for line in run_homework_mark_stage(
            setup,
            answers,
            {"1": "slice for q1"},
            "student-1",
            "Student",
        ):
            events.append(json.loads(line))
        return events

    with (
        patch("app.pipeline.map_questions_to_answers", return_value=matched),
        patch("app.pipeline.mark_with_ai", new=AsyncMock(side_effect=fake_mark)),
    ):
        events = asyncio.run(collect())

    assert events[0]["type"] == "mapping"
    assert events[0]["data"][0]["questionNumber"] == "1"
    assert events[0]["data"][0]["matchedBy"] == "number"
    assert events[0]["data"][0]["ocrSliceText"] == "slice for q1"
    assert any(event["type"] == "candidate_result" for event in events)
