"""Tests for answer_slicer OCR-anchored extraction."""

from app.answer_slicer import (
    answers_from_slices_when_ready,
    merge_sliced_answers,
    slice_answer_sheet,
)
from app.schemas import ExtractedQuestion, ExtractedStudentAnswer


def _q(number: str, label: str | None = None) -> ExtractedQuestion:
    return ExtractedQuestion(
        questionNumber=number,
        questionLabel=label or f"Q{number}",
        question=f"Problem {number}",
        confidence=0.9,
    )


def test_slice_answer_sheet_subpart_brackets():
    ocr = """
Q3.
Passage about triangles.

3(i) Area = 1/2 * b * h = 6

3(ii) Perimeter = 12 cm
"""
    questions = [
        ExtractedQuestion(
            questionNumber="3(i)",
            questionLabel="Q3(i)",
            question="Find area",
            confidence=0.9,
        ),
        ExtractedQuestion(
            questionNumber="3(ii)",
            questionLabel="Q3(ii)",
            question="Find perimeter",
            confidence=0.9,
        ),
    ]
    slices = slice_answer_sheet(ocr, questions)
    assert "3i" in slices
    assert "6" in slices["3i"]
    assert "3ii" in slices
    assert "12" in slices["3ii"]


def test_merge_sliced_answers_prefers_longer_work():
    llm_items = [
        ExtractedStudentAnswer(
            questionNumber="3i",
            questionLabel="Q3(i)",
            studentWork="",
            studentAnswer=None,
            hasStudentWork=False,
            confidence=0.4,
        )
    ]
    slices = {"3i": "Q3(i)\nArea = 1/2 * 4 * 3 = 6 sq cm"}
    merged = merge_sliced_answers(llm_items, slices)
    assert len(merged) == 1
    assert "6" in (merged[0].studentWork or "")
    assert merged[0].hasStudentWork is True


def test_answers_from_slices_requires_full_coverage():
    """Partial header coverage must not skip LLM (avoids blank Qs at 0% confidence)."""
    questions = [_q(str(i)) for i in range(1, 7)]
    # 4 of 6 covered — previously met the 75% threshold and zeroed Q4/Q5.
    partial = {
        "1": "1. work for one",
        "2": "2. work for two",
        "3": "3. work for three",
        "6": "6. work for six",
    }
    assert answers_from_slices_when_ready(partial, questions) is None


def test_answers_from_slices_when_fully_covered():
    questions = [_q(str(i)) for i in range(1, 4)]
    full = {
        "1": "1. a",
        "2": "2. b",
        "3": "3. c",
    }
    items = answers_from_slices_when_ready(full, questions)
    assert items is not None
    assert len(items) == 3
    assert all(item.hasStudentWork for item in items)
    assert all((item.confidence or 0) > 0 for item in items)
