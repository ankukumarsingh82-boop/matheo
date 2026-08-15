"""Unit tests for utility helpers."""

from app.schemas import (
    ExtractedQuestion,
    ExtractedStudentAnswer,
    QuestionMarks,
    QuestionOnlySetup,
)
from app.utils import (
    dedupe_text,
    ensure_top_level_question_coverage,
    extract_mcq_choice,
    is_title_or_header_question,
    normalize_extraction,
    normalize_question_number,
    normalize_question_text,
    split_ocr_top_level_questions,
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


def test_extract_mcq_choice_skips_crossed_out_and_takes_last():
    assert (
        extract_mcq_choice("selected option B (crossed out), selected option C") == "C"
    )
    assert extract_mcq_choice("SELECTED: B (crossed out)\nSELECTED: C") == "C"
    assert extract_mcq_choice("selected C, selected B (crossed out)") == "C"
    assert extract_mcq_choice("selected option B") == "B"
    assert extract_mcq_choice("SELECTED: B") == "B"
    assert extract_mcq_choice("selected B (crossed out)") is None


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


def test_normalize_extraction_keeps_short_diagram_as_work():
    work = "[DIAGRAM]\nPolyline L-M-P.\n[/DIAGRAM]"
    item = ExtractedStudentAnswer(
        questionNumber="7",
        questionLabel="Q7",
        question=None,
        studentWork=work,
        studentAnswer=None,
        hasStudentWork=True,
        confidence=0.8,
    )
    result = normalize_extraction(item)
    assert result.hasStudentWork is True
    assert result.studentWork is not None
    assert "[DIAGRAM]" in result.studentWork
    assert "Polyline" in result.studentWork


def test_normalize_extraction_mcq_reselection_final_choice():
    item = ExtractedStudentAnswer(
        questionNumber="11",
        questionLabel="Q11",
        question=None,
        studentWork="selected option B (crossed out), selected option C",
        studentAnswer=None,
        hasStudentWork=False,
        confidence=0.9,
    )
    result = normalize_extraction(item)
    assert result.studentAnswer == "C"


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


def test_mcq_questions_are_not_treated_as_headers():
    mcq = ExtractedQuestion(
        questionNumber="2",
        questionLabel="Q2",
        question=(
            "If x = a cos^3 t, y = a sin^3 t, then dy/dx at t = 3pi/4 is:\n"
            "    (a) -1    (b) -1/sqrt(3)"
        ),
        confidence=1,
    )
    assert is_title_or_header_question(mcq) is False


def test_copula_mcq_stem_without_options_is_not_a_header():
    """SQP-style MCQ stems ending in 'is'/'are' must stay gradable."""
    olympic = ExtractedQuestion(
        questionNumber="7",
        questionLabel="Q7",
        question=(
            "Given below is the picture of the Olympic rings made by taking five "
            "congruent circles of radius 1 cm each, intersecting in such a way that "
            "the chord formed by joining the point of intersection of two circles "
            "is also of length 1 cm. Total area of all the dotted regions "
            "(assuming the thickness of the rings to be negligible) is"
        ),
        confidence=1,
    )
    assert is_title_or_header_question(olympic) is False
    tangent = ExtractedQuestion(
        questionNumber="18",
        questionLabel="Q18",
        question=(
            "The length of a tangent drawn to a circle of radius 9 cm from a "
            "point at a distance of 41 cm from the centre of the circle is"
        ),
        confidence=1,
    )
    assert is_title_or_header_question(tangent) is False
    sum_pairs = ExtractedQuestion(
        questionNumber="10",
        questionLabel="Q10",
        question=(
            "The sum of two numbers is 1215 and their HCF is 81, then the "
            "possible pairs of such numbers are"
        ),
        confidence=1,
    )
    assert is_title_or_header_question(sum_pairs) is False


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


def test_normalize_question_text_repairs_trailing_backslash_before_close():
    raw = r"\(\frac{dy}{dx}=0\\)"
    repaired, changed = normalize_question_text(raw)
    assert changed is True
    assert repaired.endswith(r"\)")
    assert r"\\)" not in repaired


def test_normalize_question_text_repairs_log_x_misread():
    raw = r"\(\log \x-\log(a+bx)\)"
    repaired, _ = normalize_question_text(raw)
    assert r"\log \x" not in repaired
    assert r"\log x" in repaired


def test_normalize_question_text_closes_unclosed_inline_delimiter():
    raw = r"\(\text{option (b) is correct.}"
    repaired, changed = normalize_question_text(raw)
    assert changed is True
    assert repaired.endswith(r"\)")


def test_ensure_top_level_question_coverage_recovers_missing_q2():
    ocr = (
        "1. Find all the other angles inside the following rectangles.\n"
        "(i) diagram one\n"
        "2. Draw a quadrilateral whose diagonals have equal lengths of 8 cm\n"
        "(i) 30° (ii) 40°\n"
    )
    assert [n for n, _ in split_ocr_top_level_questions(ocr)] == ["1", "2"]
    items = [
        ExtractedQuestion(
            questionNumber="1",
            originalQuestionNumber="1",
            questionLabel="Q1",
            question="Find all the other angles inside the following rectangles.",
            confidence=0.9,
        )
    ]
    merged = ensure_top_level_question_coverage(ocr, items)
    assert len(merged) == 2
    assert merged[1].originalQuestionNumber == "2"
    assert "quadrilateral" in merged[1].question.lower()


def test_split_ocr_recovers_n_dot_paren_a_without_space():
    """SQP table layout prints '34.(A)' with no space after the period."""
    ocr = (
        "33. Prove that a line parallel to one side divides the other two.\n"
        "34.(A) Find the volume of a cone with radius 7 cm and height 24 cm.\n"
        "OR\n"
        "(B) Find the curved surface area of a hemisphere of radius 14 cm.\n"
        "35.(A) If the mode is 55, find x.\n"
    )
    numbers = [n for n, _ in split_ocr_top_level_questions(ocr)]
    assert numbers == ["33", "34", "35"]
    items = [
        ExtractedQuestion(
            questionNumber="33",
            originalQuestionNumber="33",
            questionLabel="Q33",
            question="Prove that a line parallel to one side divides the other two.",
            confidence=0.9,
        )
    ]
    merged = ensure_top_level_question_coverage(ocr, items)
    parents = {item.originalQuestionNumber for item in merged}
    assert "34" in parents
    assert "35" in parents


def test_split_ocr_does_not_treat_decimal_as_question_header():
    ocr = "1. The value is 3.14 approximately.\n2. Find the mean.\n"
    assert [n for n, _ in split_ocr_top_level_questions(ocr)] == ["1", "2"]
    assert "3.14" in split_ocr_top_level_questions(ocr)[0][1]


def test_split_ocr_does_not_treat_ncert_exercise_id_as_header():
    ocr = (
        "4.1 Collect the data as shown in the table below.\n"
        "5. Find the mean of the collected data.\n"
    )
    assert [n for n, _ in split_ocr_top_level_questions(ocr)] == ["5"]


def test_split_ocr_q_prefixed_headers():
    ocr = "Q1. Collecting data about favourite games.\nQ2. Look at these tally marks.\n"
    assert [n for n, _ in split_ocr_top_level_questions(ocr)] == ["1", "2"]
    assert "tally" in split_ocr_top_level_questions(ocr)[1][1].lower()


def test_split_ocr_does_not_treat_questions_range_as_header():
    ocr = (
        "Questions 1 to 20 carry 1 mark each.\n"
        "Q1. Find the mean of 2, 4 and 6.\n"
        "Q2. Find the median.\n"
    )
    assert [n for n, _ in split_ocr_top_level_questions(ocr)] == ["1", "2"]


def test_split_ocr_does_not_treat_one_unit_as_header():
    ocr = (
        "Q11. A teacher asked 20 students how they come to school.\n"
        "d) Suggest one suitable scale (example: 1 unit = ______ students).\n"
    )
    numbers = [n for n, _ in split_ocr_top_level_questions(ocr)]
    assert numbers == ["11"]
    assert "1 unit" in split_ocr_top_level_questions(ocr)[0][1]
