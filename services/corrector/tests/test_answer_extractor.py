"""Regression tests for answer extract prompt formatting and batching."""

import asyncio
from unittest.mock import patch

from app.answer_extractor import (
    ANSWER_EXTRACT_PROMPT,
    EXTRACT_BATCH_SIZE,
    _merge_batch_results,
    _normalize_extract_result,
    _ocr_for_batch,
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
    )
    assert "\\text{...}" in rendered
    assert "{questions_json}" not in rendered
    assert "{slice_hints}" not in rendered
    assert "- Q1: x = 4" in rendered
    assert "student work with \\text{proved}" in rendered


def test_answer_extract_prompt_covers_diagram_table_and_crossed_out():
    assert "[DIAGRAM]" in ANSWER_EXTRACT_PROMPT
    assert "hasStudentWork=true" in ANSWER_EXTRACT_PROMPT
    assert "row and column pairing" in ANSWER_EXTRACT_PROMPT
    assert "crossed out" in ANSWER_EXTRACT_PROMPT.lower()
    assert (
        "final non-rejected" in ANSWER_EXTRACT_PROMPT.lower()
        or "non-crossed-out" in ANSWER_EXTRACT_PROMPT
    )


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


def test_normalize_extract_result_snapshots_raw_llm_work():
    raw = "x=1\nx=1\nanswer 2"
    result = AnswerExtractResult(
        items=[
            ExtractedStudentAnswer(
                questionNumber="1",
                questionLabel="Q1",
                studentWork=raw,
                hasStudentWork=True,
                confidence=0.9,
            )
        ]
    )
    out = _normalize_extract_result(result, None)
    assert out.items[0].llmStudentWork == raw
    assert out.items[0].studentWork != raw  # deduped


def test_ocr_for_batch_scopes_when_all_slices_present():
    questions = [
        ExtractedQuestion(
            questionNumber="1", questionLabel="Q1", question="q1", confidence=0.9
        ),
        ExtractedQuestion(
            questionNumber="2", questionLabel="Q2", question="q2", confidence=0.9
        ),
    ]
    slices = {"1": "work one", "2": "work two"}
    scoped = _ocr_for_batch("FULL OCR SHEET", slices, questions)
    assert "FULL OCR" not in scoped
    assert "### Q1" in scoped and "work one" in scoped
    assert "### Q2" in scoped and "work two" in scoped
    # Missing a slice → fail-open to full OCR
    assert _ocr_for_batch("FULL OCR SHEET", {"1": "work one"}, questions) == "FULL OCR SHEET"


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
    calls: list[dict] = []

    async def fake_once(ocr, batch, student_answer_override=None, slice_hints=None, subject=None):
        calls.append(
            {
                "nums": [q.questionNumber for q in (batch or [])],
                "ocr": ocr,
                "hints": slice_hints,
            }
        )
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

    slices = {str(i): f"slice body {i}" for i in range(1, 5)}
    with patch.object(mod, "_extract_answers_once", side_effect=fake_once):
        result = asyncio.run(
            extract_answers("FULL_SHEET_OCR", questions, answer_slices=slices)
        )

    assert sorted(c["nums"] for c in calls) == [["1", "2"], ["3", "4"]]
    for call in calls:
        assert "FULL_SHEET_OCR" not in call["ocr"]
        assert "### Q" in call["ocr"]
        assert call["hints"] is not None
        if call["nums"] == ["1", "2"]:
            assert "Q1:" in call["hints"] and "Q2:" in call["hints"]
            assert "Q3:" not in call["hints"]
    assert [item.questionNumber for item in result.items] == ["1", "2", "3", "4"]
    assert EXTRACT_BATCH_SIZE >= 1


def test_merge_batch_results_dedupes_and_stubs_missing():
    known = [
        ExtractedQuestion(
            questionNumber=str(i),
            questionLabel=f"Q{i}",
            question=f"Question {i}",
            confidence=0.9,
        )
        for i in range(1, 4)
    ]
    batch_results = [
        AnswerExtractResult(
            items=[
                ExtractedStudentAnswer(
                    questionNumber="1",
                    questionLabel="Q1",
                    studentWork="first",
                    hasStudentWork=True,
                    confidence=0.9,
                ),
                ExtractedStudentAnswer(
                    questionNumber="1",
                    questionLabel="Q1",
                    studentWork="duplicate",
                    hasStudentWork=True,
                    confidence=0.5,
                ),
            ]
        ),
        AnswerExtractResult(
            items=[
                ExtractedStudentAnswer(
                    questionNumber="2",
                    questionLabel="Q2",
                    studentWork="two",
                    hasStudentWork=True,
                    confidence=0.8,
                ),
            ]
        ),
    ]
    merged = _merge_batch_results(batch_results, known)
    by_num = {item.questionNumber: item for item in merged.items}
    assert by_num["1"].studentWork == "first"
    assert by_num["2"].studentWork == "two"
    assert by_num["3"].hasStudentWork is False
    assert [item.questionNumber for item in merged.items] == ["1", "2", "3"]


def test_answer_extract_prompt_covers_numeric_crossed_out_rewrite():
    assert "Ans 1 [STRIKE]123[ENDSTRIKE] 242" in ANSWER_EXTRACT_PROMPT
    assert 'studentAnswer is "242"' in ANSWER_EXTRACT_PROMPT
    assert 'studentAnswer is "5,000"' in ANSWER_EXTRACT_PROMPT
