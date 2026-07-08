"""Unit tests for utility helpers."""

from app.schemas import (
    ExtractedQuestion,
    ExtractedStudentAnswer,
    QuestionMarks,
    QuestionOnlySetup,
)
from app.utils import (
    dedupe_text,
    normalize_extraction,
    normalize_question_number,
    validate_question_only_setup,
)


def test_normalize_question_number():
    assert normalize_question_number("Q1") == "1"
    assert normalize_question_number("1.") == "1"
    assert normalize_question_number("Question 2(a)") == "2a"
    assert normalize_question_number("2 (a)") == "2a"
    assert normalize_question_number("3[i]") == "3i"
    assert normalize_question_number("3(i)") == "3i"


def test_dedupe_text():
    assert dedupe_text("a\na\nb") == "a\nb"
    assert dedupe_text("hellohello") == "hello"


def test_normalize_extraction_strips_question_copy():
    item = ExtractedStudentAnswer(
        questionNumber="1",
        questionLabel="Q1",
        question="Solve x^2 = 4",
        studentWork="Solve x^2 = 4",
        studentAnswer=None,
        hasStudentWork=True,
        confidence=0.9,
    )
    result = normalize_extraction(item)
    assert result.hasStudentWork is False


def test_validate_question_only_setup():
    setup = QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="1",
                questionLabel="Q1",
                question="Solve x^2 = 4",
                confidence=0.9,
            )
        ],
        marks=[QuestionMarks(questionNumber="1", maxMarks=3)],
    )
    validate_question_only_setup(setup)


def test_validate_question_only_setup_rejects_zero_marks():
    setup = QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="1",
                questionLabel="Q1",
                question="Solve x^2 = 4",
                confidence=0.9,
            )
        ],
        marks=[QuestionMarks(questionNumber="1", maxMarks=0)],
    )
    try:
        validate_question_only_setup(setup)
        assert False, "should raise"
    except ValueError:
        pass
