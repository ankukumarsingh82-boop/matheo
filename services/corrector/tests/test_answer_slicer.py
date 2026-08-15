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


def test_slice_header_with_no_content_is_dropped():
    ocr = "1. a = 2\n2. b = 5\n3."
    slices = slice_answer_sheet(ocr, [_q("1"), _q("2"), _q("3")])
    assert "3" not in slices
    assert slices["1"] == "a = 2"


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


def test_build_slice_hints_formats_anchors():
    hints = build_slice_hints({"2": "mean = 12.5\nmore lines", "1": "sum = 5050"})
    lines = hints.splitlines()
    assert lines[0] == "- Q1: sum = 5050"
    assert lines[1] == "- Q2: mean = 12.5"
    assert build_slice_hints({}) == "(none)"


def test_build_slice_hints_skips_diagram_tag_line():
    hints = build_slice_hints(
        {
            "4": "[DIAGRAM]\nA broken polyline with points L M P Q R.\n[/DIAGRAM]",
            "5": "[DIAGRAM]\nTwo rays meet; 150° near the vertex.\n[/DIAGRAM]",
        }
    )
    assert "- Q4: A broken polyline" in hints
    assert "- Q5: Two rays meet" in hints
    assert "[DIAGRAM]" not in hints.split("Q4:")[1].splitlines()[0]


def test_tagged_ans_prefix_labels_text_block():
    ocr = "[TEXT]\nAns1. 1+1=2 , 1+2=3\n[/TEXT]\n[TEXT]\nAns2. x=4\n[/TEXT]"
    slices = slice_answer_sheet(ocr, [_q("1"), _q("2")])
    assert slices["1"].startswith("1+1=2")
    assert "Ans1" not in slices["1"]
    assert slices["2"] == "x=4"
    assert build_slice_hints(slices) != "(none)"


def test_tagged_geometry_gap_fills_q4_q5():
    """Unlabeled diagram+text between Ans3 and Ans6 map to Q4/Q5, not Q3."""
    ocr = """
[TEXT]
Ans1. 1+1=2
[/TEXT]
[TEXT]
Ans2.
Powers of 2 Powers of 3
2^1 = 2
[/TEXT]
[TEXT]
Ans3. multiply the triangular
4 6x4 = 6 6+1 = 7
4. 6x4 = 6
[/TEXT]
[DIAGRAM]
A broken polyline with points L M P Q R.
[/DIAGRAM]
[TEXT]
line segments
LM, MP, PQ, QR
Point P & R
[/TEXT]
[DIAGRAM]
Two rays meet; 150° is written near the drawing.
[/DIAGRAM]
[TEXT]
Ans6. P Q
[/TEXT]
[TEXT]
Ans7.
[/TEXT]
[DIAGRAM]
A circled "1/2" on a line PQ.
[/DIAGRAM]
[TEXT]
Ans8.
[/TEXT]
[DIAGRAM]
An angle sketch with 140°.
[/DIAGRAM]
"""
    questions = [_q(str(i)) for i in range(1, 9)]
    slices = slice_answer_sheet(ocr, questions)
    assert set(slices) == {"1", "2", "3", "4", "5", "6", "7", "8"}
    assert "1+1=2" in slices["1"]
    assert "Powers of 2" in slices["2"]
    assert "triangular" in slices["3"]
    assert "polyline" not in slices["3"]
    assert "150°" not in slices["3"]
    assert "[DIAGRAM]" in slices["4"]
    assert "polyline" in slices["4"]
    assert "LM, MP, PQ, QR" in slices["4"]
    assert "150°" in slices["5"]
    assert "polyline" not in slices["5"]
    assert slices["6"] == "P Q"
    assert "1/2" in slices["7"]
    assert "140°" in slices["8"]
    # Mid-block "4. 6x4 = 6" must not create a false Q4 header split.
    assert "4. 6x4 = 6" in slices["3"]
    hints = build_slice_hints(slices)
    assert hints != "(none)"
    assert "- Q4:" in hints


def test_tagged_mid_block_numeral_is_not_header():
    ocr = (
        "[TEXT]\nAns1. Area work\n"
        "4. 6x4 = 6\n"
        "more steps\n"
        "[/TEXT]\n"
        "[TEXT]\nAns2. done\n[/TEXT]"
    )
    slices = slice_answer_sheet(ocr, [_q("1"), _q("2")])
    assert "4. 6x4 = 6" in slices["1"]
    assert slices["2"] == "done"
    assert "4. 6x4" not in slices.get("4", "")


def test_partial_tag_ocr_splits_raw_ans_headers():
    """Real s3p1/s3p2 cleaned OCR: Ans2–Ans5/Ans7–Ans8 live in untagged raw gaps."""
    ocr = """
[TEXT]
Ans1: 1+1=2 , 1+2=3 , 1+3=4 , 1+4=5 , 1+5=6
[/TEXT]
Powers of 2
Powers of 3
Ans2.
2^1 = 2
2^2 = 4
2^3 = 6
2^4 = 8
2^5 = 10
3^1 = 3
3^2 = 6
3^3 = 9
3^4 = 12
3^5 = 15
Ans3: multiply the triangular
Triangular number multiply of 6 add 1
4 6x1 = 6 6+1 = 7
3 6x3 = 18 18+1 = 19
6 6x6 = 36 36+1 = 37
10 6x10 = 60 60+1 = 61
15 6x15 = 90 90+1 = 91
Ans4.
line segments
LM, MP, PQ, QR
Point P & R
[DIAGRAM]
A broken polyline made of four connected segments. Point L is at the lower left. A segment rises from L up to point M near the upper left. From M, a segment slopes down to point P near the lower middle. From P, a segment rises up to point Q near the upper middle. From Q, a segment slopes down to point R on the right. The letters L, M, P, Q, and R are written near the corresponding points. No arrows, tick marks, shading, or measurements are visible.
[/DIAGRAM]
Ans5.
150°
[TEXT]
Ans6. P Q
[/TEXT]
Ans7.
Ans8.
[DIAGRAM]
A handwritten angle sketch. One ray slopes down from the upper left toward a vertex near the middle of the page. From that vertex, another ray extends horizontally to the right. A small angle arc is drawn at the vertex on the lower side of the slanted ray and above the horizontal ray. The number "140°" is written to the right of the vertex, above the horizontal ray.
[/DIAGRAM]
A second handwritten angle sketch. One ray is a vertical line descending from near the upper middle of the page to a vertex lower down. From that vertex, another ray extends horizontally to the right. A small angle arc is drawn at the vertex on the right side of the vertical ray and above the horizontal ray. The number "95°" is written to the right of the vertical ray and near the horizontal ray.
"""
    questions = [_q(str(i)) for i in range(1, 9)]
    slices = slice_answer_sheet(ocr, questions)

    assert set(slices) == {"1", "2", "3", "4", "5", "6", "8"}
    assert "1+1=2" in slices["1"]
    assert "Powers of 2" in slices["2"]
    assert "2^1 = 2" in slices["2"]
    assert "polyline" not in slices["2"]
    assert "triangular" in slices["3"]
    assert "[DIAGRAM]" in slices["4"]
    assert "polyline" in slices["4"]
    assert "LM, MP, PQ, QR" in slices["4"]
    assert "150°" in slices["5"]
    assert slices["6"] == "P Q"
    assert "7" not in slices
    assert "140°" in slices["8"]
    assert "95°" in slices["8"]
    # Table rows like "2^1 = 2" must not become a false Q2 from bare "2."
    assert "2^1 = 2" in slices["2"]
    hints = build_slice_hints(slices)
    assert "- Q2:" in hints and "Powers" in hints
    assert "- Q4:" in hints and "line segments" in hints
    assert "- Q7:" not in hints
    assert "- Q8:" in hints and "angle" in hints.lower()


def test_q_attribute_labels_blocks_directly():
    """Rung 1: OCR-written q= attribution wins without any header in the body."""
    ocr = (
        "[TEXT q=1]\nAns1. 1+1=2\n[/TEXT]\n"
        "[DIAGRAM q=4]\nA broken polyline with points L M P Q R.\n[/DIAGRAM]\n"
        "[TEXT q=4]\nline segments LM, MP\n[/TEXT]\n"
        "[DIAGRAM q=5]\nTwo rays meet; 150 degrees.\n[/DIAGRAM]"
    )
    questions = [_q(str(i)) for i in range(1, 6)]
    slices = slice_answer_sheet(ocr, questions)
    assert set(slices) == {"1", "4", "5"}
    assert slices["1"] == "1+1=2"  # redundant Ans1 header stripped
    assert "polyline" in slices["4"]
    assert "line segments" in slices["4"]
    assert "150" in slices["5"]


def test_q_attribute_strips_ans_misread_as_10_prefix():
    """Handwritten Ans N often OCRs as 10N; drop that label, not the answer."""
    ocr = (
        "[TEXT q=1]\n1010,1,2,3,4,5\n[/TEXT]\n"
        "[TEXT q=2]\n102 2),3^4\n[/TEXT]\n"
        "[TEXT q=5]\n105 111°\n[/TEXT]\n"
        "[TEXT q=8]\n108) Ans\n[/TEXT]\n"
        "[DIAGRAM q=8]\nTwo angle drawings labeled 140° and 95°.\n[/DIAGRAM]"
    )
    questions = [_q(str(i)) for i in range(1, 9)]
    slices = slice_answer_sheet(ocr, questions)
    assert slices["1"] == "0,1,2,3,4,5"
    assert slices["2"] == "2),3^4"
    assert slices["5"] == "111°"
    assert slices["8"].startswith("108) Ans")
    assert "140°" in slices["8"]


def test_q_attribute_does_not_strip_10n_when_it_is_the_answer():
    """10N is a real answer when nothing follows, or a unit/digit is glued on."""
    questions = [_q("2"), _q("5")]
    lone = slice_answer_sheet("[TEXT q=5]\n105\n[/TEXT]", questions)
    assert lone["5"] == "105"
    degree = slice_answer_sheet("[TEXT q=5]\n105°\n[/TEXT]", questions)
    assert degree["5"] == "105°"
    glued = slice_answer_sheet("[TEXT q=2]\n1024\n[/TEXT]", questions)
    assert glued["2"] == "1024"


def test_q_attribute_out_of_range_falls_through():
    """q= beyond the published range must not invent a question."""
    ocr = "[TEXT q=12]\nstray page marker work\n[/TEXT]\n[TEXT q=2]\nx=4\n[/TEXT]"
    slices = slice_answer_sheet(ocr, [_q("1"), _q("2")])
    assert "12" not in slices
    assert slices["2"] == "x=4"
    # Unattributable content gap-fills onto the only missing key.
    assert "stray page marker" in slices.get("1", "")


def test_sequential_bare_number_headers_split_raw():
    """Rung 3: standalone 'N.' lines split only when N follows the sequence."""
    ocr = (
        "[TEXT]\nAns4. line segments LM, MP\n[/TEXT]\n"
        "5.\n"
        "150 degrees\n"
        "6.\n"
        "P Q\n"
    )
    questions = [_q(str(i)) for i in range(1, 7)]
    slices = slice_answer_sheet(ocr, questions)
    assert "150 degrees" in slices.get("5", "")
    assert "P Q" in slices.get("6", "")
    assert "150 degrees" not in slices.get("4", "")


def test_bare_number_with_content_after_is_not_a_header():
    """'4. 6x4 = 6' (content on the same line) must never split in tagged mode."""
    ocr = (
        "[TEXT]\nAns3. multiply the triangular\n[/TEXT]\n"
        "4. 6x4 = 6\n"
        "more working\n"
        "[TEXT]\nAns5. done\n[/TEXT]"
    )
    questions = [_q(str(i)) for i in range(1, 6)]
    slices = slice_answer_sheet(ocr, questions)
    assert "4. 6x4 = 6" in slices.get("4", "") or "4. 6x4 = 6" in slices.get("3", "")
    # The bare split must not have happened (content would lose the "4." token).
    combined = "\n".join(slices.values())
    assert "4. 6x4 = 6" in combined


def test_out_of_sequence_bare_number_is_ignored():
    """A lone '2.' after Ans5 is out of sequence — stays content, not a header."""
    ocr = (
        "[TEXT]\nAns5. angle work\n[/TEXT]\n"
        "2.\n"
        "stray numeral line\n"
        "[TEXT]\nAns6. P Q\n[/TEXT]"
    )
    questions = [_q(str(i)) for i in range(1, 7)]
    slices = slice_answer_sheet(ocr, questions)
    assert "stray numeral line" not in slices.get("2", "")


def test_stem_keyword_assigns_misordered_diagram():
    """Rung 4: diagram content matches Q4's stem even when order suggests Q5."""
    q4 = ExtractedQuestion(
        questionNumber="4",
        questionLabel="Q4",
        question="Name the line segments in the figure. Which marked points are on two segments?",
        confidence=0.9,
    )
    q5 = ExtractedQuestion(
        questionNumber="5",
        questionLabel="Q5",
        question="Measure the angle shown using a protractor.",
        confidence=0.9,
    )
    ocr = (
        "[TEXT]\nAns3. triangular numbers work\n[/TEXT]\n"
        "[DIAGRAM]\nAn angle of 150 degrees measured at a vertex between two rays.\n[/DIAGRAM]\n"
        "[DIAGRAM]\nA polyline of connected line segments with marked points L M P Q R.\n[/DIAGRAM]\n"
        "[TEXT]\nAns6. P Q\n[/TEXT]"
    )
    questions = [_q("1"), _q("2"), _q("3"), q4, q5, _q("6")]
    slices = slice_answer_sheet(ocr, questions)
    # Positional zip would give Q4 the angle and Q5 the polyline; keywords fix it.
    assert "segments" in slices.get("4", "")
    assert "angle" in slices.get("5", "")
