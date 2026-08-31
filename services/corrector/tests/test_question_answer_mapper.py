"""Tests for the question_answer_mapper matching ladder."""

from app.question_answer_mapper import map_questions_to_answers
from app.schemas import (
    ExtractedQuestion,
    ExtractedStudentAnswer,
    QuestionMarks,
    QuestionOnlySetup,
)


def _setup(
    numbers: list[str],
    marks: float = 3,
    class_level: int | None = None,
    subject: str | None = None,
) -> QuestionOnlySetup:
    return QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber=number,
                questionLabel=f"Q{number}",
                question=f"Problem {number}",
                confidence=0.9,
            )
            for number in numbers
        ],
        marks=[QuestionMarks(questionNumber=number, maxMarks=marks) for number in numbers],
        classLevel=class_level,
        subject=subject,
    )


def _item(
    number: str,
    work: str | None,
    confidence: float = 0.9,
    answer: str | None = None,
) -> ExtractedStudentAnswer:
    return ExtractedStudentAnswer(
        questionNumber=number,
        questionLabel=f"Q{number}",
        studentWork=work,
        studentAnswer=answer,
        hasStudentWork=bool(work),
        confidence=confidence,
    )


def test_map_questions_to_answers_by_number():
    setup = _setup(["1", "2"])
    matched = map_questions_to_answers(setup, [_item("1", "x = 2", answer="x = 2")])
    assert len(matched) == 2
    assert matched[0].studentAnswer == "x = 2"
    assert matched[0].maxMarks == 3
    assert matched[0].matchedBy == "number"
    assert matched[1].noAttempt is True
    assert matched[1].matchedBy == "none"


def test_map_questions_to_answers_copies_class_level():
    setup = _setup(["1"], class_level=7)
    matched = map_questions_to_answers(setup, [_item("1", "work")])
    assert matched[0].classLevel == 7


def test_map_questions_to_answers_copies_subject():
    setup = _setup(["1"], subject="physics")
    matched = map_questions_to_answers(setup, [_item("1", "work")])
    assert matched[0].subject == "physics"


def test_duplicate_key_prefers_content_bearing_item():
    setup = _setup(["1"])
    matched = map_questions_to_answers(
        setup,
        [_item("1", None, confidence=0.0), _item("1", "x = 4")],
    )
    assert matched[0].studentWork == "x = 4"
    assert matched[0].noAttempt is False


def test_roman_arabic_variant_match():
    """Setup says 3(i)/3(ii); items were keyed 3(1)/3(2)."""
    setup = _setup(["3(i)", "3(ii)"])
    matched = map_questions_to_answers(
        setup,
        [_item("3(1)", "area = 6"), _item("3(2)", "perimeter = 12")],
    )
    assert matched[0].studentWork == "area = 6"
    assert matched[0].matchedBy == "variant"
    assert matched[0].extractionConfidence <= 0.6
    assert matched[1].studentWork == "perimeter = 12"


def test_variant_does_not_steal_from_real_question():
    """When both 3(i) and 3(1) are published questions, no variant crossover."""
    setup = _setup(["3(i)", "3(1)"])
    matched = map_questions_to_answers(setup, [_item("3(1)", "work for arabic")])
    assert matched[0].noAttempt is True  # 3(i) must not take 3(1)'s item
    assert matched[1].studentWork == "work for arabic"
    assert matched[1].matchedBy == "number"


def test_consistent_offset_reassigns_misnumbered_items():
    """Student numbered answers 4..6 against published questions 1..3."""
    setup = _setup(["1", "2", "3"])
    items = [
        _item("4", "work alpha"),
        _item("5", "work beta"),
        _item("6", "work gamma"),
    ]
    matched = map_questions_to_answers(setup, items)
    assert [m.studentWork for m in matched] == ["work alpha", "work beta", "work gamma"]
    assert all(m.matchedBy == "offset" for m in matched)
    assert all((m.extractionConfidence or 1) <= 0.6 for m in matched)


def test_offset_overrides_empty_coverage_fillers():
    """Coverage-guard fillers must not block the offset rescue."""
    setup = _setup(["1", "2"])
    items = [
        _item("1", None, confidence=0.0),  # filler from ensure_coverage
        _item("2", None, confidence=0.0),
        _item("3", "work one"),
        _item("4", "work two"),
    ]
    matched = map_questions_to_answers(setup, items)
    assert matched[0].studentWork == "work one"
    assert matched[1].studentWork == "work two"
    assert all(m.matchedBy == "offset" for m in matched)


def test_no_offset_when_shift_ambiguous():
    setup = _setup(["1", "2", "3", "4"])
    # items 5,6 could shift by 2 (→3,4) or by 4 (→1,2): ambiguous, no rescue.
    matched = map_questions_to_answers(setup, [_item("5", "a = 1"), _item("6", "b = 2")])
    assert all(m.noAttempt for m in matched)


def test_content_rescue_uses_slice_grounding():
    """LLM misnumbered an item; its work matches question 2's slice."""
    setup = _setup(["1", "2"])
    slice_two = "dy/dx = 2x sin x + x^2 cos x by the product rule applied twice"
    matched = map_questions_to_answers(
        setup,
        [
            _item("1", "x + 3 = 7 so x = 4"),
            _item("7", slice_two, confidence=0.9),
        ],
        {"2": slice_two},
    )
    assert matched[1].studentWork == slice_two
    assert matched[1].matchedBy == "content"
    assert matched[1].extractionConfidence <= 0.6


def test_parent_item_shared_across_subparts():
    """All work written under '3.' while setup has 3(i)/3(ii)."""
    setup = _setup(["3(i)", "3(ii)"])
    parent_work = "part i: area = 6\npart ii: perimeter = 12"
    matched = map_questions_to_answers(
        setup, [_item("3", parent_work, answer="6 and 12")]
    )
    assert matched[0].studentWork == parent_work
    assert matched[1].studentWork == parent_work
    assert all(m.matchedBy == "parent" for m in matched)
    assert all((m.extractionConfidence or 1) <= 0.6 for m in matched)
    # Parent's final answer is not copied — it may belong to another subpart.
    assert matched[0].studentAnswer is None


def test_parent_fallback_skipped_when_parent_is_a_question():
    setup = _setup(["3", "3(i)"])
    matched = map_questions_to_answers(setup, [_item("3", "parent work")])
    assert matched[0].studentWork == "parent work"
    assert matched[1].noAttempt is True  # item 3 belongs to question 3 only


def test_empty_matched_item_upgraded_from_slice():
    setup = _setup(["1"])
    matched = map_questions_to_answers(
        setup,
        [_item("1", None, confidence=0.9)],
        {"1": "x + 3 = 7 so x = 4"},
    )
    assert matched[0].noAttempt is False
    assert matched[0].studentWork == "x + 3 = 7 so x = 4"
    assert matched[0].extractionConfidence == 0.6


def test_verified_no_attempt_confidence_passes_through():
    setup = _setup(["1"])
    matched = map_questions_to_answers(setup, [_item("1", None, confidence=0.0)])
    assert matched[0].noAttempt is True
    assert matched[0].extractionConfidence == 0.0
    assert matched[0].matchedBy == "number"
