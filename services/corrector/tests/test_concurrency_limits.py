"""Tests for concurrency clamps and chat LLM call budget."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from pydantic import BaseModel

from app.answer_extractor import extract_answers
from app.concurrency_limits import clamp_int
from app.llm import chat_llm_budget, structured
from app.schemas import AnswerExtractResult, ExtractedQuestion, ExtractedStudentAnswer


def test_clamp_int_default_when_unset(monkeypatch):
    monkeypatch.delenv("TEST_CLAMP_X", raising=False)
    assert clamp_int("TEST_CLAMP_X", default=7, lo=1, hi=10) == 7


def test_clamp_int_hard_max(monkeypatch):
    monkeypatch.setenv("TEST_CLAMP_X", "999")
    assert clamp_int("TEST_CLAMP_X", default=7, lo=1, hi=10) == 10


def test_clamp_int_hard_min(monkeypatch):
    monkeypatch.setenv("TEST_CLAMP_X", "-5")
    assert clamp_int("TEST_CLAMP_X", default=7, lo=1, hi=10) == 1


def test_clamp_int_invalid_falls_back_to_default(monkeypatch):
    monkeypatch.setenv("TEST_CLAMP_X", "nope")
    assert clamp_int("TEST_CLAMP_X", default=7, lo=1, hi=10) == 7


class _Tiny(BaseModel):
    ok: bool = True


def test_chat_llm_budget_blocks_after_limit(monkeypatch):
    async def _run():
        with chat_llm_budget(max_calls=2):
            with patch("app.llm.get_chat_llm") as get_llm:
                llm = AsyncMock()
                structured_llm = AsyncMock()
                structured_llm.ainvoke = AsyncMock(return_value=_Tiny(ok=True))
                llm.with_structured_output = lambda schema: structured_llm
                get_llm.return_value = llm

                await structured("one", _Tiny, retries=0)
                await structured("two", _Tiny, retries=0)
                with pytest.raises(RuntimeError, match="budget exceeded"):
                    await structured("three", _Tiny, retries=0)

    asyncio.run(_run())


def test_extract_answers_runs_batches_concurrently(monkeypatch):
    import app.answer_extractor as mod

    monkeypatch.setattr(mod, "EXTRACT_BATCH_SIZE", 2)
    monkeypatch.setattr(mod, "EXTRACT_BATCH_PAUSE_S", 0)
    monkeypatch.setattr(mod, "EXTRACT_CONCURRENCY", 4)

    questions = [
        ExtractedQuestion(
            questionNumber=str(i),
            questionLabel=f"Q{i}",
            question=f"Question {i}",
            confidence=0.9,
        )
        for i in range(1, 5)
    ]
    in_flight = 0
    max_in_flight = 0

    async def fake_once(
        ocr,
        batch,
        student_answer_override=None,
        slice_hints=None,
        extra_instructions=None,
    ):
        nonlocal in_flight, max_in_flight
        in_flight += 1
        max_in_flight = max(max_in_flight, in_flight)
        await asyncio.sleep(0.05)
        in_flight -= 1
        return AnswerExtractResult(
            items=[
                ExtractedStudentAnswer(
                    questionNumber=q.questionNumber,
                    questionLabel=q.questionLabel,
                    hasStudentWork=False,
                    confidence=0.0,
                )
                for q in (batch or [])
            ]
        )

    with patch.object(mod, "_extract_answers_once", side_effect=fake_once):
        result = asyncio.run(extract_answers("OCR", questions))

    assert max_in_flight >= 2
    assert [item.questionNumber for item in result.items] == ["1", "2", "3", "4"]
