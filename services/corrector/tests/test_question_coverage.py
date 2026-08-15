from app.or_choice import annotate_or_branches, detect_or_branches
from app.schemas import ExtractedQuestion
from app.utils import complete_truncated_subparts, ensure_top_level_question_coverage


def _item(number: str, body: str) -> ExtractedQuestion:
    return ExtractedQuestion(
        questionNumber=number,
        originalQuestionNumber=number,
        questionLabel=f"Q{number}",
        question=body,
        passage=None,
        confidence=0.9,
    )


def _parents(items: list[ExtractedQuestion]) -> list[str]:
    return [q.originalQuestionNumber for q in items]


DATA_HANDLING_PAGE2 = """
Q10. The number of books borrowed from a library on five days is:
a) On which day were the most books borrowed?
b) On which day were the least books borrowed?
c) How many books were borrowed on Monday and Thursday together?
Q11. A teacher asked 20 students how they come to school. The data is:
Bus – 8,   Bicycle – 5,   Walking – 4,   Car – 3
a) Complete the tally table below:
 Mode of Transport
 Tally Marks
 Number of Students
 Bus
 8
 Bicycle
 5
 Walking
 4
 Car
 3
b) Which mode is used by the greatest number of students?
c) Which mode is used by the least number of students?
d) Suggest one suitable scale for a bar graph of this data (example: 1 unit = ______ students).
 All the best!
"""


def test_coverage_restores_trailing_q11_prefixed():
    items = [
        _item(str(n), f"Question {n} stem with enough text to stay a real item.")
        for n in range(1, 11)
    ]
    covered = ensure_top_level_question_coverage(DATA_HANDLING_PAGE2, items)
    assert "11" in _parents(covered)
    q11 = next(q for q in covered if q.originalQuestionNumber == "11")
    assert "Mode of Transport" in q11.question
    assert "1 unit" in q11.question
    assert "12" not in _parents(covered)


def test_coverage_restores_interior_q36_prefixed():
    ocr = (
        "Q35. If the mode of the following distribution is 55, find the mean of the data.\n"
        "Q36. The following table shows the frequency of heights of students in a class.\n"
        "Q37. Find the median of the given frequency distribution of marks.\n"
    )
    items = [
        _item("35", "If the mode of the following distribution is 55, find the mean of the data."),
        _item("37", "Find the median of the given frequency distribution of marks."),
    ]
    covered = ensure_top_level_question_coverage(ocr, items)
    assert "36" in _parents(covered)
    q36 = next(q for q in covered if q.originalQuestionNumber == "36")
    assert "frequency of heights" in q36.question.lower()


def test_coverage_restores_trailing_no_space_after_period():
    ocr = (
        "10. Find the median of the data set given below in the table.\n"
        "11.The mean of the first five odd numbers is required here.\n"
    )
    items = [
        _item("10", "Find the median of the data set given below in the table."),
    ]
    covered = ensure_top_level_question_coverage(ocr, items)
    assert "11" in _parents(covered)
    q11 = next(q for q in covered if q.originalQuestionNumber == "11")
    assert "first five odd" in q11.question.lower()


def test_coverage_does_not_invent_q12_when_inventory_stops_at_11():
    items = [
        _item(str(n), f"Question {n} stem with enough text to stay a real item.")
        for n in range(1, 11)
    ]
    covered = ensure_top_level_question_coverage(DATA_HANDLING_PAGE2, items)
    assert "11" in _parents(covered)
    assert "12" not in _parents(covered)


def test_coverage_does_not_treat_one_unit_as_extra_parent():
    items = [
        _item("1", "A teacher asks every student about their favourite game and writes it down."),
        _item("11", "A teacher asked 20 students how they come to school."),
    ]
    covered = ensure_top_level_question_coverage(DATA_HANDLING_PAGE2, items)
    parents = _parents(covered)
    assert parents.count("1") == 1
    numeric = sorted(int(p) for p in parents if p and p.isdigit())
    assert 1 in numeric
    assert 11 in numeric
    assert all(n in (1, 10, 11) or n <= 11 for n in numeric)


def test_coverage_ignores_instruction_lines_when_real_questions_present():
    ocr = (
        "General Instructions:\n"
        "1. This question paper contains 5 sections and 11 questions.\n"
        "2. Use of calculator is not permitted during the examination.\n"
        "Questions 1 to 20 carry 1 mark each.\n"
        "Q1. Find the mean of 2, 4 and 6 from the given data set.\n"
        "Q2. Find the median of the first five odd numbers given below.\n"
        "Q11. A teacher asked 20 students how they come to school by bus.\n"
    )
    items = [
        _item("1", "Find the mean of 2, 4 and 6 from the given data set."),
        _item("2", "Find the median of the first five odd numbers given below."),
        _item("11", "A teacher asked 20 students how they come to school by bus."),
    ]
    covered = ensure_top_level_question_coverage(ocr, items)
    parents = _parents(covered)
    assert parents.count("1") == 1
    assert parents.count("2") == 1
    assert "20" not in parents
    assert len(covered) == 3


def test_coverage_crops_q10_when_it_swallowed_q11_header():
    swallowed = (
        "The number of books borrowed from a library on five days is given.\n"
        "c) How many books were borrowed on Monday and Thursday together?\n"
        "Q11. A teacher asked 20 students how they come to school. The data is:\n"
        "a) Complete the tally table below:\n"
    )
    items = [_item("10", swallowed)]
    covered = ensure_top_level_question_coverage(DATA_HANDLING_PAGE2, items)
    q10 = next(q for q in covered if q.originalQuestionNumber == "10")
    q11 = next(q for q in covered if q.originalQuestionNumber == "11")
    assert "Q11." not in q10.question
    assert "teacher asked 20 students" in q11.question.lower()


def test_coverage_uses_layout_when_ocr_lacks_q11_header():
    ocr = (
        "Q10. The number of books borrowed from a library on five days is given below.\n"
        "All the best!\n"
    )
    layout = (
        "Q10. The number of books borrowed from a library on five days is given below.\n"
        "Q11. A teacher asked 20 students how they come to school. The data is Bus 8.\n"
        "a) Complete the tally table for mode of transport.\n"
        "All the best!\n"
    )
    items = [
        _item("10", "The number of books borrowed from a library on five days is given below."),
    ]
    covered = ensure_top_level_question_coverage(ocr, items, layout_text=layout)
    assert "11" in _parents(covered)
    q11 = next(q for q in covered if q.originalQuestionNumber == "11")
    assert "mode of transport" in q11.question.lower()


def test_coverage_prefers_ocr_slice_over_layout_when_both_have_header():
    ocr = (
        "Q10. Library books on five days.\n"
        "Q11. OCR version of the school transport tally question with enough text.\n"
    )
    layout = (
        "Q10. Library books on five days.\n"
        "Q11. LAYOUT version should not be used when OCR already has this header.\n"
    )
    items = [_item("10", "Library books on five days.")]
    covered = ensure_top_level_question_coverage(ocr, items, layout_text=layout)
    q11 = next(q for q in covered if q.originalQuestionNumber == "11")
    assert "OCR version" in q11.question
    assert "LAYOUT version" not in q11.question


def test_complete_truncated_38b_appends_suffix_not_new_parent():
    ocr = (
        "37. Find the value of x from the given linear equation.\n"
        "38. Read the passage and answer the questions that follow.\n"
        "(a) Find the probability that a student likes maths.\n"
        "(b) Find the probability that a student likes science.\n"
        "39. Prove that the tangents drawn from an external point are equal.\n"
    )
    items = [
        _item("37", "Find the value of x from the given linear equation."),
        _item(
            "38",
            "Read the passage and answer the questions that follow.\n"
            "(a) Find the probability that a student likes maths.",
        ),
        _item("39", "Prove that the tangents drawn from an external point are equal."),
    ]
    covered = ensure_top_level_question_coverage(ocr, items)
    completed = complete_truncated_subparts(ocr, covered)
    parents = _parents(completed)
    assert parents.count("38") == 1
    q38 = next(q for q in completed if q.originalQuestionNumber == "38")
    assert "likes science" in q38.question.lower()
    assert "(b)" in q38.question


def test_complete_truncated_does_not_splice_middle_subpart_hole():
    ocr = (
        "38. Read the passage and answer.\n"
        "(a) Find the probability that a student likes maths.\n"
        "(b) Find the probability that a student likes science.\n"
        "(c) Find the probability that a student likes both.\n"
    )
    items = [
        _item(
            "38",
            "Read the passage and answer.\n"
            "(a) Find the probability that a student likes maths.\n"
            "(c) Find the probability that a student likes both.",
        ),
    ]
    completed = complete_truncated_subparts(ocr, items)
    q38 = completed[0]
    assert q38.question.count("likes science") == 0
    assert q38.question.count("likes both") == 1


def test_complete_truncated_roman_ii_suffix():
    ocr = (
        "38. Read the case study and answer.\n"
        "(i) Find the probability that a student likes maths.\n"
        "(ii) Find the probability that a student likes science.\n"
        "39. Prove that a tangent is perpendicular to the radius.\n"
    )
    items = [
        _item(
            "38",
            "Read the case study and answer.\n"
            "(i) Find the probability that a student likes maths.",
        ),
        _item("39", "Prove that a tangent is perpendicular to the radius."),
    ]
    completed = complete_truncated_subparts(ocr, items)
    q38 = next(q for q in completed if q.originalQuestionNumber == "38")
    assert "likes science" in q38.question.lower()
    assert "(ii)" in q38.question.lower()
    assert [q.originalQuestionNumber for q in completed].count("38") == 1


def test_complete_truncated_skips_mcq_abcd_options():
    ocr = (
        "Q1. A teacher asks every student about their favourite game. What is the teacher doing?\n"
        "A. Guessing\n"
        "B. Collecting data\n"
        "C. Drawing a bar graph\n"
        "D. Measuring length\n"
        "Q2. Look at these tally marks and count them carefully.\n"
    )
    items = [
        _item(
            "1",
            "A teacher asks every student about their favourite game. What is the teacher doing?\n"
            "A. Guessing\n"
            "B. Collecting data\n"
            "C. Drawing a bar graph\n"
            "D. Measuring length",
        ),
        _item("2", "Look at these tally marks and count them carefully."),
    ]
    completed = complete_truncated_subparts(ocr, items)
    q1 = next(q for q in completed if q.originalQuestionNumber == "1")
    assert "(b)" not in q1.question.lower()
    assert q1.question == items[0].question


def test_coverage_restores_24_loose_header_without_period():
    # No period after 24 → strict slice misses it; loose gap recovery restores it.
    ocr = (
        "23. If AP and DQ are medians of triangles ABC and DEF respectively, "
        "prove that AB/DE equals AP/DQ.\n"
        "24 (A) A horse, a cow and a goat are tied, each by ropes of length seven "
        "metres at the vertices of a triangular field. Find the area of the field "
        "that cannot be grazed by the animals.\n"
        "OR\n"
        "(B) Find the area of the major segment of a circle of radius seven "
        "centimetres if the central angle measures sixty degrees.\n"
        "25. A triangle ABC is drawn to circumscribe a circle of radius four centimetres.\n"
    )
    items = [
        _item("23", "If AP and DQ are medians prove AB/DE equals AP/DQ."),
        _item("25", "A triangle ABC is drawn to circumscribe a circle of radius four centimetres."),
    ]
    covered = ensure_top_level_question_coverage(ocr, items)
    parents = [q.originalQuestionNumber for q in covered]
    assert "24" in parents
    q24 = next(q for q in covered if q.originalQuestionNumber == "24")
    assert "horse" in q24.question.lower()
    assert "OR" in q24.question
    assert "major segment" in q24.question.lower()

    # Clean body (pre-OCR-prep) still detects as internal choice.
    assert detect_or_branches(q24.question) is not None
    annotated = annotate_or_branches(covered)
    branches = next(q for q in annotated if q.originalQuestionNumber == "24").orBranches
    assert branches is not None
    assert len(branches) == 2
    assert branches[0].label == "A"
    assert branches[1].label == "B"


def test_coverage_restores_31_space_paren_a():
    ocr = (
        "30. On a particular day, Vidhi and Unnati flip coins for probability.\n"
        "31 (A) The monthly income of Aryan and Babban are in the ratio 5:4 and "
        "their monthly expenditures are in the ratio 7:5. If each saves Rs 9000 "
        "per month, find their monthly incomes.\n"
        "OR\n"
        "(B) Solve the following system of linear equations graphically: "
        "x + 2y = 3, 2x - 3y + 8 = 0.\n"
        "32. A train travels at a certain average speed for a distance of 63 km.\n"
    )
    items = [
        _item("30", "Vidhi and Unnati flip coins for probability."),
        _item("32", "A train travels at a certain average speed for a distance of 63 km."),
    ]
    covered = ensure_top_level_question_coverage(ocr, items)
    assert "31" in [q.originalQuestionNumber for q in covered]
    q31 = next(q for q in covered if q.originalQuestionNumber == "31")
    assert "monthly income" in q31.question.lower()
    assert "OR" in q31.question


def test_coverage_restores_35_loose_header():
    ocr = (
        "34. (A) From a solid right circular cone, whose height is 6 cm and "
        "radius of base is 4 cm, a conical cavity of height 3 cm is scooped out. "
        "Find the surface area.\n"
        "OR\n"
        "(B) An ice cream cone with a hemispherical top is given. Find the volume.\n"
        "35 (A) If the mode of the following distribution is 55, then find the "
        "mean of the data given in the table of class intervals.\n"
        "OR\n"
        "(B) The median of the following distribution of heights is 30. Find "
        "the missing frequencies.\n"
        "36. In a class, the teacher asks every student to write an example of AP.\n"
    )
    items = [
        _item("34", "(A) cone cavity surface area\nOR\n(B) ice cream volume"),
        _item("36", "In a class, the teacher asks every student to write an example of AP."),
    ]
    covered = ensure_top_level_question_coverage(ocr, items)
    assert "35" in [q.originalQuestionNumber for q in covered]
    q35 = next(q for q in covered if q.originalQuestionNumber == "35")
    assert "mode" in q35.question.lower()
    assert "OR" in q35.question
