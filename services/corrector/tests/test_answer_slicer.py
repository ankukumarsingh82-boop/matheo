"""Tests for answer_slicer OCR-anchored extraction."""

from app.answer_slicer import merge_sliced_answers, slice_answer_sheet
from app.schemas import ExtractedQuestion, ExtractedStudentAnswer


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
