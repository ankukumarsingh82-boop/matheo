"""Regression: mapper must not remumber student OCR slices onto setup order.

The old remap_slices_to_gradable_questions path shifted every answer after a
false-positive header classification (copula MCQ stems). Nest now sends
paper-numbered setups; slices stay keyed by what the student wrote.
"""

from app.question_answer_mapper import map_questions_to_answers
from app.schemas import (
    ExtractedQuestion,
    ExtractedStudentAnswer,
    QuestionMarks,
    QuestionOnlySetup,
)


def _q(number: str, text: str) -> ExtractedQuestion:
    return ExtractedQuestion(
        questionNumber=number,
        questionLabel=f"Q{number}",
        question=text,
        confidence=1.0,
    )


def test_mapper_keeps_paper_number_slices_for_copula_mcq_stems():
    """Q7/Q10-style stems must not trigger a cascading remumber."""
    setup = QuestionOnlySetup(
        questions=[
            _q("6", "Which one of the following is not a quadratic equation?"),
            _q(
                "7",
                "Given below is the picture of the Olympic rings made by taking "
                "five congruent circles of radius 1 cm each, intersecting in such "
                "a way that the chord formed by joining the point of intersection "
                "of two circles is also of length 1 cm. Total area of all the "
                "dotted regions (assuming the thickness of the rings to be "
                "negligible) is",
            ),
            _q("8", "A pair of dice is tossed. The probability of not getting a sum of 8 is"),
            _q("9", "If 2 sin 5x = √3, 0° ≤ x ≤ 90°, then x is equal to"),
        ],
        marks=[
            QuestionMarks(questionNumber=n, maxMarks=1)
            for n in ("6", "7", "8", "9")
        ],
    )
    olympic = "r = 1 cm, common chord = 1 cm, area = 5(pi/6 - sqrt(3)/4)"
    dice = "Total = 36 favourable (sum 8) = 5 P(not 8) = 31/36"
    trig = "2 sin 5x = sqrt(3), 5x = 60, x = 12"
    items = [
        ExtractedStudentAnswer(
            questionNumber="6",
            questionLabel="Q6",
            studentWork="(C) is not quadratic",
            hasStudentWork=True,
            confidence=0.9,
        ),
        ExtractedStudentAnswer(
            questionNumber="7",
            questionLabel="Q7",
            studentWork=olympic,
            hasStudentWork=True,
            confidence=0.9,
        ),
        ExtractedStudentAnswer(
            questionNumber="8",
            questionLabel="Q8",
            studentWork=dice,
            hasStudentWork=True,
            confidence=0.9,
        ),
        ExtractedStudentAnswer(
            questionNumber="9",
            questionLabel="Q9",
            studentWork=trig,
            hasStudentWork=True,
            confidence=0.9,
        ),
    ]
    slices = {
        "6": "(C) is not quadratic",
        "7": olympic,
        "8": dice,
        "9": trig,
    }
    matched = map_questions_to_answers(setup, items, slices)
    by_number = {m.questionNumber: m for m in matched}
    assert "r = 1" in (by_number["7"].studentWork or "")
    assert "31/36" in (by_number["8"].studentWork or "")
    assert "x = 12" in (by_number["9"].studentWork or "")
    assert by_number["7"].matchedBy == "number"
    assert by_number["8"].matchedBy == "number"
    assert not any(m.noAttempt for m in matched)


def test_map_uses_slice_when_llm_answer_missing():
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
