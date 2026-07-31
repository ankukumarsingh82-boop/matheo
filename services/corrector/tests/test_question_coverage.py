from app.or_choice import annotate_or_branches, detect_or_branches
from app.schemas import ExtractedQuestion
from app.utils import ensure_top_level_question_coverage


def _item(number: str, body: str) -> ExtractedQuestion:
    return ExtractedQuestion(
        questionNumber=number,
        originalQuestionNumber=number,
        questionLabel=f"Q{number}",
        question=body,
        passage=None,
        confidence=0.9,
    )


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
