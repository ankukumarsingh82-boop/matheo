"""Tests for case study passage OCR extraction."""

from app.case_study_passage import extract_passage_from_ocr, fill_case_study_passages
from app.schemas import ExtractedQuestion


def test_extract_passage_from_ocr_standard():
    ocr = (
        "22. Short question.\n\n"
        "23. A factory produces two types of products. Revenue from A is Rs 120.\n"
        "Based on the above, answer the following:\n"
        "(i) Formulate the LPP.\n"
        "(ii) Find maximum revenue."
    )
    passage = extract_passage_from_ocr(ocr, "23", "(i)")
    assert passage is not None
    assert "factory" in passage.lower()
    assert "(i)" not in passage


def test_fill_case_study_passages_from_ocr():
    ocr = (
        "23. A factory produces two types of products. Revenue from A is Rs 120 per unit.\n"
        "Based on the above, answer the following:\n"
        "(i) Formulate the linear programming problem.\n"
        "(ii) Find the maximum revenue."
    )
    questions = [
        ExtractedQuestion(
            questionNumber="23(i)",
            questionLabel="Q23(i)",
            question="Formulate the linear programming problem.",
            confidence=0.9,
        ),
        ExtractedQuestion(
            questionNumber="23(ii)",
            questionLabel="Q23(ii)",
            question="Find the maximum revenue.",
            confidence=0.9,
        ),
    ]
    result = fill_case_study_passages(questions, ocr)
    assert all(q.passage for q in result)
    assert "factory" in (result[0].passage or "").lower()


def test_fill_does_not_touch_single_questions():
    ocr = "5. Solve x^2 = 4."
    questions = [
        ExtractedQuestion(
            questionNumber="5",
            questionLabel="Q5",
            question="Solve x^2 = 4.",
            confidence=0.9,
        )
    ]
    result = fill_case_study_passages(questions, ocr)
    assert result[0].passage is None
