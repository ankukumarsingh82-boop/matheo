"""Unit tests for diagram block parsing, rehydration, and unlabeled figure wrap."""

from __future__ import annotations

from app.diagram_generator import (
    attach_diagram_text_from_question,
    collect_diagram_parts_from_text,
    combine_diagram_text,
    extract_diagram_blocks,
    rehydrate_diagram_parts,
    strip_diagram_blocks,
    wrap_unlabeled_figure_prose,
)
from app.schemas import ExtractedQuestion

CHANGE2_OCR_Q1 = """
Find all the other angles inside the following rectangles.
(i)
[DIAGRAM]
Rectangle ABCD with diagonals AC and DB intersecting at O
Vertices: A bottom-left, B bottom-right, C top-right, D top-left
Equal-length tick marks on AO, BO, CO, and DO
Angle at A between AB and AC is 30°
[/DIAGRAM]
(ii)
Rectangle PQRS with diagonals QS and PR intersecting at O
Vertices: Q top-left, R top-right, S bottom-right, P bottom-left
Diagonal QS from Q to S and diagonal PR from P to R
Equal-length tick marks on QO, RO, PO, and SO
Angle at O between the upper diagonal segments is 110°
""".strip()

CHANGE2_FULL_OCR = f"""1. {CHANGE2_OCR_Q1}
2. Draw a quadrilateral whose diagonals have equal lengths of 8 cm and that bisect each other, and intersect at an angle of
(i) 30°    (ii) 40°    (iii) 90°    (iv) 140°
"""


def test_extract_diagram_blocks():
    text = (
        "Find angles.\n"
        "[DIAGRAM]\nRectangle ABCD\n∠A = 30°\n[/DIAGRAM]\n"
        "(i)\n"
        "[DIAGRAM]\nRectangle PQRS\n110°\n[/DIAGRAM]"
    )
    blocks = extract_diagram_blocks(text)
    assert len(blocks) == 2
    assert "Rectangle ABCD" in blocks[0]
    assert "110°" in blocks[1]


def test_strip_and_combine_diagram_blocks():
    text = "Stem\n[DIAGRAM]\nTriangle ABC\n[/DIAGRAM]\nmore"
    stripped = strip_diagram_blocks(text)
    assert "Stem" in stripped and "more" in stripped
    assert "[DIAGRAM]" not in stripped
    combined = combine_diagram_text(["Triangle ABC"])
    assert combined is not None
    assert combined.startswith("[DIAGRAM]")
    assert "Triangle ABC" in combined


def test_attach_diagram_text_from_question():
    item = ExtractedQuestion(
        questionNumber="1",
        questionLabel="Q1",
        question=(
            "Find all the other angles inside the following rectangles.\n"
            "[DIAGRAM]\nRectangle ABCD with ∠BAC = 30°\n[/DIAGRAM]"
        ),
        confidence=0.9,
    )
    attach_diagram_text_from_question(item)
    assert item.diagramText is not None
    assert "Rectangle ABCD" in item.diagramText
    assert "Find all the other angles" in item.question
    assert "[DIAGRAM]" not in item.question
    assert len(item.diagrams) == 1


def test_wrap_unlabeled_figure_prose_change2_style():
    wrapped = wrap_unlabeled_figure_prose(CHANGE2_OCR_Q1)
    parts = collect_diagram_parts_from_text(wrapped)
    assert len(parts) == 2
    bodies = "\n".join(p.body for p in parts)
    assert "Rectangle ABCD" in bodies
    assert "30°" in bodies or "30" in bodies
    assert "Rectangle PQRS" in bodies
    assert "110°" in bodies or "110" in bodies
    assert parts[0].label == "(i)"
    assert parts[1].label == "(ii)"


def test_collect_parts_from_latex_subpart_markers():
    ocr = r"""
1. Find all the other angles inside the following rectangles.
\[\text{Rectangle }ABCD\text{ with diagonals }AC\text{ and }DB\text{ intersecting at }O\]
\[\text{Vertices: }A\text{ bottom-left, }B\text{ bottom-right, }C\text{ top-right, }D\text{ top-left}\]
\[\text{Tick marks indicate equal segments on }AO, BO, CO,\text{ and }DO\]
\[\text{At }A,\text{ the angle between }AB\text{ and }AC\text{ is }30^\circ\]
\[\text{Sub-part label: }(i)\]
\[\text{Rectangle }PQRS\text{ with diagonals }QS\text{ and }PR\text{ intersecting at }O\]
\[\text{Vertices: }P\text{ bottom-left, }Q\text{ top-left, }R\text{ top-right, }S\text{ bottom-right}\]
\[\text{Angle at the intersection of the diagonals is }110^\circ\]
\[\text{Sub-part label: }(ii)\]
2. Draw a quadrilateral
"""
    parts = collect_diagram_parts_from_text(ocr)
    assert len(parts) == 2
    assert parts[0].label == "(i)"
    assert parts[1].label == "(ii)"
    assert "ABCD" in parts[0].body
    assert "PQRS" in parts[1].body


def test_rehydrate_from_ocr_when_extract_dropped_diagrams():
    item = ExtractedQuestion(
        questionNumber="1",
        originalQuestionNumber="1",
        questionLabel="Q1",
        question=(
            "Find all the other angles inside the following rectangles.\n"
            "(i)\n\n(ii)\n"
            "Rectangle PQRS with diagonals QS and PR intersecting at O\n"
            "Vertices: Q top-left, R top-right, S bottom-right, P bottom-left\n"
            "Angle at O is 110°"
        ),
        confidence=0.9,
    )
    parts = rehydrate_diagram_parts(item, CHANGE2_FULL_OCR)
    assert len(parts) == 2
    assert "ABCD" in parts[0].body
    assert "PQRS" in parts[1].body


# Change3 OCR shape: tagged (i) then unlabeled PQRS with trailing Sub-part label (ii)
CHANGE3_OCR_Q1 = """
Find all the other angles inside the following rectangles.
[DIAGRAM]
Rectangle ABCD with diagonals AC and BD intersecting at the center
Vertices: A bottom-left, B bottom-right, C top-right, D top-left
Tick marks show corresponding equal segments on the diagonals
Angle at A between AB and AC is marked 30°
Sub-part label: (i)
[/DIAGRAM]
Rectangle PQRS with diagonals PR and QS intersecting at the center
Vertices: P bottom-left, Q top-left, R top-right, S bottom-right
Tick marks show corresponding equal segments on both diagonals
Angle at the intersection of the diagonals is marked 110°
Sub-part label: (ii)
""".strip()

CHANGE3_FULL_OCR = f"""1. {CHANGE3_OCR_Q1}
2. Draw a quadrilateral whose diagonals have equal lengths of 8 cm
"""


def test_change3_ocr_merges_tagged_and_unlabeled_parts():
    parts = collect_diagram_parts_from_text(CHANGE3_OCR_Q1)
    assert len(parts) == 2
    assert parts[0].label == "(i)"
    assert parts[1].label == "(ii)"
    assert "ABCD" in parts[0].body
    assert "PQRS" in parts[1].body


def test_change3_rehydrate_and_strip_stem():
    from app.diagram_generator import attach_diagram_parts_to_question

    item = ExtractedQuestion(
        questionNumber="1",
        originalQuestionNumber="1",
        questionLabel="Q1",
        question=(
            "Find all the other angles inside the following rectangles.\n"
            "Rectangle PQRS with diagonals PR and QS intersecting at the center\n"
            "Sub-part label: (ii)"
        ),
        confidence=0.9,
    )
    parts = rehydrate_diagram_parts(item, CHANGE3_FULL_OCR)
    assert len(parts) == 2
    attach_diagram_parts_to_question(item, parts)
    assert len(item.diagrams) == 2
    assert "PQRS" not in (item.question or "")
    assert "Find all the other angles" in (item.question or "")


def test_reject_blank_svg():
    from app.diagram_generator import _reject_blank_svg

    empty = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>'
    try:
        _reject_blank_svg(empty, None)
        raise AssertionError("expected blank SVG rejection")
    except ValueError as exc:
        assert "drawable" in str(exc).lower()

    with_shape = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">'
        '<line x1="0" y1="0" x2="10" y2="10" stroke="black"/>'
        "</svg>"
    )
    _reject_blank_svg(with_shape, None)
