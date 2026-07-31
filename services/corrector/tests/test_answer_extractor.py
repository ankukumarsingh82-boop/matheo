"""Regression tests for answer extract prompt formatting and batching."""

import asyncio
from unittest.mock import patch

from app.answer_extractor import (
    ANSWER_EXTRACT_PROMPT,
    EXTRACT_BATCH_SIZE,
    _questions_json_for_extract,
    extract_answers,
)
from app.schemas import AnswerExtractResult, ExtractedQuestion, ExtractedStudentAnswer


def test_answer_extract_prompt_format_accepts_latex_text_braces():
    """\\text{...} in the template must be doubled so str.format does not crash.

    Undoubled braces caused: Replacement index 0 out of range for positional args tuple
    during homework grading before any LLM call.
    """
    rendered = ANSWER_EXTRACT_PROMPT.format(
        questions_json="[]",
        student_answer_override="",
        slice_hints="- Q1: x = 4",
        answer_sheet_ocr="Q1\nstudent work with \\text{proved}",
        extra_instructions="",
    )
    assert "\\text{...}" in rendered
    assert "{questions_json}" not in rendered
    assert "{slice_hints}" not in rendered
    assert "- Q1: x = 4" in rendered
    assert "student work with \\text{proved}" in rendered


def test_questions_json_for_extract_drops_heavy_fields():
    question = ExtractedQuestion(
        questionNumber="1",
        questionLabel="Q1",
        question="Solve x=1",
        confidence=0.9,
        diagramSvg="<svg/>",
        diagramText="triangle",
        diagramImageUrls=["https://example.com/x.png"],
    )
    payload = _questions_json_for_extract([question])
    assert "Solve x=1" in payload
    assert "diagramSvg" not in payload
    assert "diagramText" not in payload
    assert "diagramImageUrls" not in payload
    assert "<svg" not in payload


def test_extract_answers_batches_large_papers(monkeypatch):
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
    calls: list[list[str]] = []

    async def fake_once(
        ocr,
        batch,
        student_answer_override=None,
        slice_hints=None,
        extra_instructions=None,
    ):
        calls.append([q.questionNumber for q in (batch or [])])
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

    assert sorted(calls) == [["1", "2"], ["3", "4"]]
    assert [item.questionNumber for item in result.items] == ["1", "2", "3", "4"]
    assert EXTRACT_BATCH_SIZE >= 1
