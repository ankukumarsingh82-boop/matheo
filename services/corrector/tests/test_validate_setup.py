"""Tests for validate_setup module."""

from app.schemas import ExtractedQuestion, QuestionMarks, QuestionOnlySetup
from app.utils import validate_question_only_setup


def test_validate_setup_orphan_mark():
    setup = QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="1",
                questionLabel="Q1",
                question="Q",
                confidence=0.9,
            )
        ],
        marks=[
            QuestionMarks(questionNumber="1", maxMarks=2),
            QuestionMarks(questionNumber="99", maxMarks=1),
        ],
    )
    try:
        validate_question_only_setup(setup)
        assert False, "should raise"
    except ValueError as exc:
        assert "99" in str(exc)
