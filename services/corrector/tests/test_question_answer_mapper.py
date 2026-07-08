"""Tests for question_answer_mapper."""

from app.question_answer_mapper import map_questions_to_answers
from app.schemas import (
    ExtractedQuestion,
    ExtractedStudentAnswer,
    QuestionMarks,
    QuestionOnlySetup,
)


def test_map_questions_to_answers_by_number():
    setup = QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="1",
                questionLabel="Q1",
                question="Solve x^2 = 4",
                confidence=0.9,
            ),
            ExtractedQuestion(
                questionNumber="2",
                questionLabel="Q2",
                question="Find derivative of x^2",
                confidence=0.9,
            ),
        ],
        marks=[
            QuestionMarks(questionNumber="1", maxMarks=3),
            QuestionMarks(questionNumber="2", maxMarks=4),
        ],
    )
    answers = [
        ExtractedStudentAnswer(
            questionNumber="1",
            questionLabel="Q1",
            studentWork="x = 2",
            studentAnswer="x = 2",
            hasStudentWork=True,
            confidence=0.9,
        ),
    ]
    matched = map_questions_to_answers(setup, answers)
    assert len(matched) == 2
    assert matched[0].studentAnswer == "x = 2"
    assert matched[0].maxMarks == 3
    assert matched[1].noAttempt is True
