"""Tests for answer_slicer OCR-anchored slicing."""

from app.answer_slicer import build_slice_hints, slice_answer_sheet
from app.schemas import ExtractedQuestion


def _q(number: str, label: str | None = None) -> ExtractedQuestion:
    return ExtractedQuestion(
        questionNumber=number,
        questionLabel=label or f"Q{number}",
        question=f"Problem {number}",
        confidence=0.9,
    )


def test_slice_answer_sheet_subpart_brackets():
    ocr = """
Q3.
Passage about triangles.

3(i) Area = 1/2 * b * h = 6

3(ii) Perimeter = 12 cm
"""
    questions = [_q("3(i)", "Q3(i)"), _q("3(ii)", "Q3(ii)")]
    slices = slice_answer_sheet(ocr, questions)
    assert "3i" in slices
    assert "6" in slices["3i"]
    assert "3ii" in slices
    assert "12" in slices["3ii"]


def test_slice_strips_header_token_from_chunk():
    ocr = "1. x + 3 = 7\nx = 4\n2. y = 9"
    slices = slice_answer_sheet(ocr, [_q("1"), _q("2")])
    assert slices["1"].startswith("x + 3 = 7")
    assert slices["2"] == "y = 9"


def test_slice_decimal_is_not_a_header():
    """A work line starting with 3.14 must not steal question 3's slice."""
    ocr = (
        "1. Area of circle r = 7\n"
        "A = pi r^2\n"
        "3.14 * 49 = 153.86\n"
        "final A = 154 cm^2\n"
        "2. Perimeter = 44 cm\n"
        "3. Volume = 1437.33 cm^3"
    )
    slices = slice_answer_sheet(ocr, [_q("1"), _q("2"), _q("3")])
    assert "3.14" in slices["1"]
    assert "154" in slices["1"]
    assert "1437.33" in slices["3"]
    assert "153.86" not in slices["3"]


def test_slice_reattempt_chunks_are_concatenated():
    """A second attempt at Q2 later in the sheet must be kept, not dropped."""
    ocr = (
        "1. sum = 5050\n"
        "2. first attempt x = 3\n"
        "3. slope m = 2\n"
        "2. second attempt x = 2 or x = 3"
    )
    slices = slice_answer_sheet(ocr, [_q("1"), _q("2"), _q("3")])
    assert "first attempt" in slices["2"]
    assert "second attempt" in slices["2"]
    assert "second attempt" not in slices["3"]


def test_slice_ignores_headers_beyond_published_range():
    """Numbered artifacts (page markers, dates) above max question stay in place."""
    ocr = "1. work for one\n12) continued working\n2. work for two"
    slices = slice_answer_sheet(ocr, [_q("1"), _q("2")])
    assert set(slices) == {"1", "2"}
    assert "continued working" in slices["1"]


def test_slice_latex_fenced_headers():
    """OCR that wraps each answer as \\[7.\\; ...\\] must still slice by number."""
    ocr = (
        r"\[6.\; (A)\; (x+2)^2=2(x+3)\]" "\n"
        r"not quadratic" "\n"
        r"\[7.\; r=1\text{ cm}\]" "\n"
        r"area = 5(pi/6 - sqrt(3)/4)" "\n"
        r"\[8.\; \text{Total}=36\]" "\n"
        r"P(not 8)=31/36" "\n"
        r"\[9.\; 2\sin 5x=\sqrt{3}\]" "\n"
        r"x=12"
    )
    slices = slice_answer_sheet(ocr, [_q("6"), _q("7"), _q("8"), _q("9")])
    assert "7" in slices
    assert "r=1" in slices["7"] or "area" in slices["7"]
    assert "31/36" in slices["8"]
    assert "x=12" in slices["9"]


def test_slice_or_branch_header_folds_onto_parent():
    """Student wrote 34.(B); setup only publishes 34 — credit the parent."""
    ocr = (
        "33. Basic proportionality theorem proof\n"
        "34.(B) Radius of cone = 3 cm, Height = 12 cm\n"
        "Total volume of ice-cream = 36 pi\n"
        "35. Median = 155.71 cm"
    )
    slices = slice_answer_sheet(ocr, [_q("33"), _q("34"), _q("35")])
    assert "34" in slices
    assert "(B)" in slices["34"]
    assert "36 pi" in slices["34"]
    assert "34b" not in slices
    assert "155.71" in slices["35"]


def test_slice_or_branch_multiple_choices_concatenated_on_parent():
    ocr = (
        "31.(A) Income ratio A : B = 3 : 4\n"
        "A = 90000\n"
        "31.(B) 2x + y = 6\n"
        "x = 2\n"
        "32. Original speed = 9 km/hr"
    )
    slices = slice_answer_sheet(ocr, [_q("31"), _q("32")])
    assert "31" in slices
    assert "(A)" in slices["31"]
    assert "(B)" in slices["31"]
    assert "90000" in slices["31"]
    assert "9 km/hr" in slices["32"]


def test_slice_header_with_no_content_is_dropped():
    ocr = "1. a = 2\n2. b = 5\n3."
    slices = slice_answer_sheet(ocr, [_q("1"), _q("2"), _q("3")])
    assert "3" not in slices
    assert slices["1"] == "a = 2"


def test_build_slice_hints_formats_anchors():
    hints = build_slice_hints({"2": "mean = 12.5\nmore lines", "1": "sum = 5050"})
    lines = hints.splitlines()
    assert lines[0] == "- Q1: sum = 5050"
    assert lines[1] == "- Q2: mean = 12.5"
    assert build_slice_hints({}) == "(none)"


def test_slice_tolerates_non_numeric_question_labels():
    ocr = "1. a = 2\n2. b = 5"
    slices = slice_answer_sheet(ocr, [_q("1"), _q("7-VI"), _q("2")])
    assert slices["1"] == "a = 2"
    assert slices["2"] == "b = 5"
