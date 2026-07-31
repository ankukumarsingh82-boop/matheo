"""Tests for the question_answer_mapper matching ladder."""

from app.question_answer_mapper import map_questions_to_answers
from app.schemas import (
    ExtractedQuestion,
    ExtractedStudentAnswer,
    QuestionMarks,
    QuestionOnlySetup,
)


def _setup(numbers: list[str], marks: float = 3) -> QuestionOnlySetup:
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


# The page holding Q36 and Q37 was never photographed, so neither question has a
# slice. Extraction still produced items keyed 36/37 filled with Q35's work, and
# those matched on the exact-number rung at full confidence — the marker then
# awarded partial credit for another question's answer.
Q35_WORK = (
    "Let the first term be a and common difference d. "
    "a + 9d = 25 and a + 4d = 15 so 5d = 10, d = 2 and a = 7. "
    "Sum of first 20 terms = 10(2*7 + 19*2) = 520"
)


def test_missing_page_work_borrowed_by_exact_number_match_is_demoted():
    setup = _setup(["35", "36", "37"])
    items = [
        _item("35", Q35_WORK),
        _item("36", Q35_WORK),
        _item("37", Q35_WORK),
    ]
    matched = map_questions_to_answers(setup, items, {"35": f"35. {Q35_WORK}"})

    assert matched[0].studentWork == Q35_WORK
    assert matched[0].matchedBy == "number"
    for borrowed in matched[1:]:
        assert borrowed.noAttempt is True
        assert borrowed.hasStudentWork is False
        assert borrowed.studentWork is None
        assert borrowed.ocrSliceText is None
        assert borrowed.matchedBy == "none"
        # Below Nest's 0.65 bar so the teacher is told to check the upload.
        assert borrowed.extractionConfidence == 0.0


def test_borrowed_work_demoted_even_without_a_matching_item_for_the_owner():
    """The duplicated text only exists in another question's slice."""
    setup = _setup(["35", "36"])
    matched = map_questions_to_answers(
        setup, [_item("36", Q35_WORK)], {"35": f"35. {Q35_WORK}"}
    )
    assert matched[1].noAttempt is True
    assert matched[1].matchedBy == "none"
    assert matched[1].ocrSliceText is None


def test_borrowed_work_detected_against_the_owner_item_not_just_its_slice():
    """The owner's raw slice is messy OCR; the copy matches its cleaned work."""
    setup = _setup(["35", "36"])
    matched = map_questions_to_answers(
        setup,
        [_item("35", Q35_WORK), _item("36", Q35_WORK)],
        {"35": "35. a+9d=25"},
    )
    assert matched[0].studentWork == Q35_WORK
    assert matched[1].noAttempt is True
    assert matched[1].matchedBy == "none"
    assert matched[1].ocrSliceText is None


def test_answered_question_with_its_own_slice_is_never_demoted():
    setup = _setup(["1", "2"])
    work_one = "x + 3 = 7 so x = 4 by moving the 3 across to the right hand side"
    work_two = "dy/dx = 2x sin x + x^2 cos x by the product rule applied twice"
    matched = map_questions_to_answers(
        setup,
        [_item("1", work_one), _item("2", work_two)],
        {"1": f"1. {work_one}", "2": f"2. {work_two}"},
    )
    assert matched[0].studentWork == work_one
    assert matched[1].studentWork == work_two
    assert not any(m.noAttempt for m in matched)


def test_unique_work_without_a_slice_survives_the_guard():
    """No slice can just mean the slicer missed a header — only copies are dropped."""
    setup = _setup(["1", "2"])
    work_one = "x + 3 = 7 so x = 4 by moving the 3 across to the right hand side"
    work_two = "dy/dx = 2x sin x + x^2 cos x by the product rule applied twice"
    matched = map_questions_to_answers(
        setup,
        [_item("1", work_one), _item("2", work_two)],
        {"1": f"1. {work_one}"},
    )
    assert matched[1].studentWork == work_two
    assert matched[1].noAttempt is False


def test_short_identical_mcq_answers_are_not_demoted():
    """Two questions whose answer is "B" is a coincidence, not borrowed work."""
    setup = _setup(["1", "2"])
    matched = map_questions_to_answers(
        setup,
        [_item("1", "B", answer="B"), _item("2", "B", answer="B")],
        {"1": "1. SELECTED: B"},
    )
    assert matched[1].studentAnswer == "B"
    assert matched[1].noAttempt is False


def test_parent_shared_subpart_work_is_not_demoted():
    """Rung 6 deliberately shares one parent block across subparts."""
    setup = _setup(["3(i)", "3(ii)"])
    parent_work = (
        "part i: area = 1/2 * base * height = 1/2 * 12 * 5 = 30 square cm "
        "part ii: perimeter = 12 + 5 + 13 = 30 cm using the hypotenuse"
    )
    matched = map_questions_to_answers(setup, [_item("3", parent_work)])
    assert all(m.matchedBy == "parent" for m in matched)
    assert all(m.studentWork == parent_work for m in matched)


def test_offset_rescue_still_works_alongside_the_guard():
    setup = _setup(["1", "2", "3"])
    items = [
        _item("4", "work alpha about triangles and their angle sum property"),
        _item("5", "work beta about probability of drawing a red ball from a bag"),
        _item("6", "work gamma about solving a pair of linear equations by elimination"),
    ]
    matched = map_questions_to_answers(setup, items)
    assert all(m.matchedBy == "offset" for m in matched)
    assert not any(m.noAttempt for m in matched)


def test_number_match_falls_back_to_own_slice_when_work_belongs_elsewhere():
    """Exact number match with wrong work → keep the student's own OCR slice."""
    setup = _setup(["21", "22"])
    ap_work = (
        "A.P.: 8, 10, 12, ....... has 60 terms. find sum of last 10 terms. "
        "a = 8, d = 2, n = 60 t51 = a + 50d = 108 Sum = 1170"
    )
    trig_slice = (
        "sin(A+B)=1 and cos(A-B)=sqrt(3)/2 so A+B=90 and A-B=30 hence A=60 B=30"
    )
    matched = map_questions_to_answers(
        setup,
        [_item("21", ap_work)],
        {"21": trig_slice, "22": ap_work},
    )
    assert matched[0].noAttempt is False
    assert matched[0].matchedBy == "slice"
    assert matched[0].studentWork == trig_slice
    assert matched[0].studentAnswer is None
    assert matched[0].extractionConfidence == 0.6
    assert matched[0].ocrSliceText == trig_slice


def test_number_match_not_demoted_without_own_slice():
    """Missing own slice must not trigger the relevance demotion (borrowed-work is separate)."""
    setup = _setup(["21", "22"])
    unique_work = (
        "sin(A+B)=1 and cos(A-B)=sqrt(3)/2 so A+B=90 and A-B=30 hence A=60 B=30 "
        "using complementary angles in a right triangle"
    )
    other_slice = (
        "A.P.: 8, 10, 12, ....... has 60 terms. find sum of last 10 terms. "
        "a = 8, d = 2, n = 60 t51 = a + 50d = 108 Sum = 1170"
    )
    matched = map_questions_to_answers(
        setup,
        [_item("21", unique_work)],
        {"22": other_slice},
    )
    assert matched[0].studentWork == unique_work
    assert matched[0].matchedBy == "number"
    assert matched[0].noAttempt is False


def test_number_match_not_demoted_when_own_slice_grounds():
    setup = _setup(["21"])
    work = (
        "A.P.: 8, 10, 12, ....... has 60 terms. find sum of last 10 terms. "
        "a = 8, d = 2, n = 60 t51 = a + 50d = 108 Sum = 1170"
    )
    matched = map_questions_to_answers(
        setup,
        [_item("21", work)],
        {"21": work},
    )
    assert matched[0].studentWork == work
    assert matched[0].matchedBy == "number"
    assert matched[0].noAttempt is False
