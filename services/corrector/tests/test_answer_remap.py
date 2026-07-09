"""Tests for remap_slices_to_gradable_questions."""

from app.answer_slicer import remap_slices_to_gradable_questions
from app.schemas import ExtractedQuestion


def test_remap_student_numbering_skips_title_question():
    questions = [
        ExtractedQuestion(
            questionNumber="1",
            questionLabel="Q1",
            question="INNOVATION MATHEMATICS\nTest (Differentiation) MM: 35",
            confidence=1,
        ),
        ExtractedQuestion(
            questionNumber="2",
            questionLabel="Q2",
            question="If x = a cos^3 t, y = a sin^3 t, then dy/dx at t = 3pi/4 is:",
            confidence=1,
        ),
    ]
    work = (
        "1.\nGiven, x = a cos^3 t\n"
        "dy/dx = tan t\n"
        "At t = 3pi/4, dy/dx = -1"
    )
    remapped = remap_slices_to_gradable_questions({"1": work}, questions)
    assert "2" in remapped
    assert "-1" in remapped["2"]
    assert "1" not in remapped or remapped.get("1", "") != work


def test_map_uses_slice_when_llm_answer_missing():
    from app.question_answer_mapper import map_questions_to_answers
    from app.schemas import QuestionMarks, QuestionOnlySetup

    setup = QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="2",
                questionLabel="Q2",
                question="Find dy/dx",
                confidence=0.9,
            ),
        ],
        marks=[QuestionMarks(questionNumber="2", maxMarks=2)],
    )
    matched = map_questions_to_answers(setup, [], {"2": "Given x = a cos^3 t, dy/dx = -tan t"})
    assert len(matched) == 1
    assert matched[0].noAttempt is False
    assert "tan" in (matched[0].studentWork or "")
