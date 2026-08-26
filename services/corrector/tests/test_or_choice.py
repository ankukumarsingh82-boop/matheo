from app.or_choice import annotate_or_branches, detect_or_branches
from app.schemas import ExtractedQuestion, OrBranch


SQP_Q31 = (
    "(A) The monthly income of A and B are in the ratio 5:4 and their monthly "
    "expenditures are in the ratio 7:5. If each saves Rs 9000 per month, find "
    "their monthly incomes.\n"
    "OR\n"
    "(B) Solve the following system of linear equations graphically:\n"
    "\\(x + 2y = 3\\), \\(2x - 3y + 8 = 0\\)"
)

SQP_Q34 = (
    "A solid is in the shape of a right circular cone surmounted on a hemisphere, "
    "the radius of each of them being 3.5 cm and the total height of the solid is "
    "9.5 cm. Find the volume of the solid.\n"
    "OR\n"
    "A vessel is in the form of a hollow hemisphere mounted by a hollow cylinder. "
    "The diameter of the hemisphere is 14 cm and the total height of the vessel is "
    "13 cm. Find the inner surface area of the vessel."
)

SQP_Q36_III = (
    "(A) Find the sum of the first 10 terms of the progression written by Aryan.\n"
    "OR\n"
    "(B) Which term of the two progressions will have the same value?"
)


def test_sqp_top_level_or_with_labels() -> None:
    branches = detect_or_branches(SQP_Q31)
    assert branches is not None
    assert [b.label for b in branches] == ["A", "B"]
    assert branches[0].text.startswith("The monthly income")
    assert branches[1].text.startswith("Solve the following")


def test_sqp_top_level_or_without_labels_defaults_a_b() -> None:
    branches = detect_or_branches(SQP_Q34)
    assert branches is not None
    assert [b.label for b in branches] == ["A", "B"]
    assert "cone surmounted" in branches[0].text
    assert "hollow hemisphere" in branches[1].text


def test_case_study_subpart_or() -> None:
    branches = detect_or_branches(SQP_Q36_III)
    assert branches is not None
    assert [b.label for b in branches] == ["A", "B"]


def test_inline_lowercase_or_never_triggers() -> None:
    text = (
        "State whether the number \\(\\sqrt{2} + 3\\) is rational or irrational, "
        "and justify your answer with a complete argument."
    )
    assert detect_or_branches(text) is None


def test_mcq_options_with_or_never_trigger() -> None:
    text = (
        "Which of the following is a quadratic equation? Choose (a) or (b) or another.\n"
        "(a) \\(x^2 + 1 = 0\\)\n"
        "(b) \\(x + 1 = 0\\)\n"
        "(c) \\(x^3 = 8\\)\n"
        "(d) \\(1/x = 2\\)"
    )
    assert detect_or_branches(text) is None


def test_inline_uppercase_or_after_sentence_boundary_triggers() -> None:
    text = (
        "Prove that \\(\\tan\\theta + \\cot\\theta = \\sec\\theta\\,"
        "\\csc\\theta\\) for all valid angles. OR Prove that "
        "\\(\\frac{\\cos A - \\sin A + 1}{\\cos A + \\sin A - 1} = \\csc A + \\cot A\\)."
    )
    branches = detect_or_branches(text)
    assert branches is not None
    assert len(branches) == 2


def test_column_printed_labels_do_not_leak_into_branch_text() -> None:
    """Left-column (A)/(B) labels can both land ahead of the first branch."""
    text = (
        "(A)\n\n(B)\nThe A.P 8, 10, 12, ... has 60 terms. Find the sum of the last 10 terms.\n"
        "                    OR\n"
        "Find the middle term of the A.P 6, 13, 20, ..., 230."
    )
    branches = detect_or_branches(text)
    assert branches is not None
    assert branches[0].label == "A"
    assert branches[0].text.startswith("The A.P 8")
    assert "(B)" not in branches[0].text
    assert branches[1].text.startswith("Find the middle term")


def test_short_fragment_sides_do_not_trigger() -> None:
    assert detect_or_branches("Yes.\nOR\nNo.") is None


def test_multiple_or_lines_keep_first_split_only() -> None:
    text = (
        "Find the roots of the equation \\(x^2 - 5x + 6 = 0\\) by factorisation.\n"
        "OR\n"
        "Find the discriminant of \\(2x^2 - 4x + 3 = 0\\) and hence determine the "
        "nature of its roots.\n"
        "OR\n"
        "Solve \\(x^2 = 49\\) and state both roots of the equation clearly."
    )
    branches = detect_or_branches(text)
    assert branches is not None
    assert len(branches) == 2
    # Second separator stays verbatim inside branch B
    assert "OR" in branches[1].text


def test_labeled_alternatives_without_or_line() -> None:
    """Extraction often drops the centred OR line but keeps the (A)/(B) labels."""
    text = (
        "(A) A horse, a cow and a goat are tied, each by ropes of length 14 m, at the "
        "corners A, B and C of a grassy triangular field. Find the area that can be grazed.\n"
        "(B) Find the area of the major segment of a circle of radius 5 cm, formed by a "
        "chord subtending an angle of 90° at the centre."
    )
    branches = detect_or_branches(text)
    assert branches is not None
    assert [b.label for b in branches] == ["A", "B"]
    assert branches[0].text.startswith("A horse")
    assert branches[1].text.startswith("Find the area of the major segment")


def test_labeled_alternatives_with_subpart_prefix() -> None:
    text = (
        "(iii) (A) Find the point on the x-axis which is equidistant from P and Q.\n"
        "(iii) (B) Let S be a point which divides the line joining PQ in ratio 2:3. "
        "Find the coordinates of S."
    )
    branches = detect_or_branches(text)
    assert branches is not None
    assert branches[0].text.startswith("Find the point on the x-axis")
    assert branches[1].text.startswith("Let S be a point")


def test_unsplit_case_study_is_not_treated_as_a_whole_item_choice() -> None:
    """The OR belongs to sub-part (iii), not to the passage and parts (i)/(ii)."""
    text = (
        "Two boys write arithmetic progressions on the board.\n"
        "(i) Find the 10th term of the first progression written by Aryan.\n"
        "(ii) Find the sum of the first 10 terms of the second progression.\n"
        "(iii) (A) Find the sum of the first 20 terms of Aryan's progression.\n"
        "OR\n"
        "(iii) (B) Which term of the two progressions will have the same value?"
    )
    assert detect_or_branches(text) is None


def test_unsplit_case_study_without_or_line_is_also_skipped() -> None:
    text = (
        "(i) Find the distance between P and R using the distance formula.\n"
        "(ii) Is Q the midpoint of PR? Justify by finding the midpoint of PR.\n"
        "(iii) (A) Find the point on the x-axis which is equidistant from P and Q.\n"
        "(iii) (B) Let S be a point which divides PQ in ratio 2:3. Find the coordinates of S."
    )
    assert detect_or_branches(text) is None


def test_three_labeled_parts_are_not_an_or_pair() -> None:
    text = (
        "(A) Find the monthly incomes of Aryan and Babban from the given ratios.\n"
        "(B) Solve the following system of equations graphically and find the area.\n"
        "(C) Five years hence, the father's age will be three times the son's age. "
        "Find their present ages."
    )
    assert detect_or_branches(text) is None


def test_lowercase_subparts_are_not_an_or_pair() -> None:
    text = (
        "(a) Find the sum of the first 20 terms of the given arithmetic progression.\n"
        "(b) Hence find the sum of the next 20 terms of the same progression."
    )
    assert detect_or_branches(text) is None


def test_annotate_overrides_model_supplied_branches() -> None:
    """The model can fill orBranches with junk; the deterministic parse wins."""
    item = ExtractedQuestion(
        questionNumber="21",
        questionLabel="Q21",
        question=SQP_Q34,
        confidence=0.9,
        orBranches=[OrBranch(label="OR", text="Find the middle term")],
    )
    annotate_or_branches([item])
    assert item.orBranches is not None
    assert [b.label for b in item.orBranches] == ["A", "B"]
    assert "cone surmounted" in item.orBranches[0].text


def test_annotate_clears_model_branches_when_no_choice_present() -> None:
    item = ExtractedQuestion(
        questionNumber="1",
        questionLabel="Q1",
        question="Find the HCF of 96 and 404 by the prime factorisation method.",
        confidence=0.9,
        orBranches=[OrBranch(label="OR", text="nonsense")],
    )
    annotate_or_branches([item])
    assert item.orBranches is None


def test_annotate_or_branches_fills_items() -> None:
    items = [
        ExtractedQuestion(
            questionNumber="31",
            questionLabel="Q31",
            question=SQP_Q31,
            confidence=0.9,
        ),
        ExtractedQuestion(
            questionNumber="1",
            questionLabel="Q1",
            question="Find the HCF of 96 and 404 by the prime factorisation method.",
            confidence=0.9,
        ),
    ]
    annotated = annotate_or_branches(items)
    assert annotated[0].orBranches is not None
    assert len(annotated[0].orBranches) == 2
    assert annotated[1].orBranches is None


Q23_COLLAPSED = (
    "(a) Solve the following pair of equations algebraically : 101x + 102y = 304 "
    "102x + 101y = 305 OR (b) In a pair of supplementary angles, the greater angle "
    "exceeds the smaller by 50°. Express the given situation as a system of linear "
    "equations in two variables and hence obtain the measure of each angle."
)

Q28_OR_WITH_SUBPARTS = (
    "(a) Prove that \\(\\sqrt{5}\\) is an irrational number.\n"
    "OR\n"
    "(b) Let p, q and r be three distinct prime numbers. Check whether p·q·r + q "
    "is a composite number or not. Further, give an example for 3 distinct primes "
    "p, q, r such that (i) p·q·r + 1 is a composite number. (ii) p·q·r + 1 is a "
    "prime number."
)


def test_q23_collapsed_lowercase_or_after_digit() -> None:
    branches = detect_or_branches(Q23_COLLAPSED)
    assert branches is not None
    assert [b.label for b in branches] == ["A", "B"]
    assert "101x" in branches[0].text
    assert "102x" in branches[0].text
    assert branches[1].text.startswith("In a pair of supplementary angles")


def test_q28_keeps_roman_subparts_inside_branch_b() -> None:
    branches = detect_or_branches(Q28_OR_WITH_SUBPARTS)
    assert branches is not None
    assert len(branches) == 2
    assert "(i)" in branches[1].text
    assert "(ii)" in branches[1].text


def test_compulsory_lowercase_subparts_without_or_are_not_choice() -> None:
    text = (
        "(a) Make the largest four digit number. (b) Make the smallest four digit number."
    )
    assert detect_or_branches(text) is None


def test_prose_or_never_triggers() -> None:
    assert detect_or_branches("State whether the number is rational or irrational.") is None


def test_four_option_mcq_is_not_internal_choice() -> None:
    text = (
        "The system of equations x + 5 = 0 and 2x - 1 = 0 has\n"
        "(A) No solution\n"
        "(B) Unique solution\n"
        "(C) Two solutions\n"
        "(D) Infinite solutions"
    )
    assert detect_or_branches(text) is None
