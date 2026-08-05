"""Tag-aware answer-sheet OCR cleaning (TEXT repair / DIAGRAM freeze)."""

from __future__ import annotations

from app.answer_ocr_blocks import (
    has_diagram_answer,
    parse_answer_sheet_ocr_blocks,
    render_answer_sheet_ocr_blocks,
)
from app.utils import (
    dedupe_text,
    looks_like_student_work,
    prepare_answer_sheet_ocr_for_extraction,
)


SAMPLE_DIAGRAM_HALF = (
    '[DIAGRAM]\n'
    'A line segment with a circled "1/2" near the upper middle.\n'
    "[/DIAGRAM]"
)


def test_parse_text_and_diagram_blocks():
    raw = (
        "[TEXT]\nAns1. 1+1=2\n[/TEXT]\n"
        "[DIAGRAM]\nA polyline.\n[/DIAGRAM]\n"
        "[TEXT]\nAns2. x=1\n[/TEXT]"
    )
    blocks = parse_answer_sheet_ocr_blocks(raw)
    kinds = [b.kind for b in blocks]
    assert "text" in kinds and "diagram" in kinds
    assert any(b.kind == "text" and "Ans1" in b.body for b in blocks)
    assert any(b.kind == "diagram" and "polyline" in b.body for b in blocks)
    assert "Ans1. 1+1=2" in render_answer_sheet_ocr_blocks(blocks)


def test_prepare_freezes_diagram_bare_fraction():
    cleaned = prepare_answer_sheet_ocr_for_extraction(SAMPLE_DIAGRAM_HALF)
    assert '"1/2"' in cleaned
    assert r"\frac" not in cleaned
    assert "[DIAGRAM]" in cleaned


def test_prepare_repairs_text_frac_even_when_sibling_has_frac():
    raw = (
        "[TEXT]\nAns1. already \\frac{1}{2}\n[/TEXT]\n"
        "[TEXT]\nAns2. bare 3/4 here\n[/TEXT]\n"
        '[DIAGRAM]\ncircled "1/2" stays prose\n[/DIAGRAM]'
    )
    cleaned = prepare_answer_sheet_ocr_for_extraction(raw)
    assert r"\frac{1}{2}" in cleaned
    assert r"\frac{3}{4}" in cleaned
    assert '"1/2" stays prose' in cleaned
    # Diagram must not gain a frac from "1/2"
    diagram = cleaned[cleaned.index("[DIAGRAM]") : cleaned.index("[/DIAGRAM]") + len("[/DIAGRAM]")]
    assert r"\frac" not in diagram


def test_prepare_untagged_legacy_still_repairs():
    cleaned = prepare_answer_sheet_ocr_for_extraction("Q1. Compute 3/4 of the set.")
    assert r"\frac{3}{4}" in cleaned


def test_prepare_collapses_tabs_and_spaces_in_text_only():
    raw = (
        "[TEXT]\nAns6. P    Q\nPowers of 2\tPowers of 3\n[/TEXT]\n"
        "[DIAGRAM]\nKeep  two  spaces?  No — diagram frozen as-is with  tabs\there\n[/DIAGRAM]"
    )
    cleaned = prepare_answer_sheet_ocr_for_extraction(raw)
    text_body = cleaned.split("[TEXT]", 1)[1].split("[/TEXT]", 1)[0]
    assert "P Q" in text_body
    assert "\t" not in text_body
    diagram_body = cleaned.split("[DIAGRAM]", 1)[1].split("[/DIAGRAM]", 1)[0]
    assert "\t" in diagram_body or "  " in diagram_body


def test_looks_like_student_work_ignores_diagram_frac():
    blob = (
        "[TEXT]\nAns7.\n[/TEXT]\n"
        "[DIAGRAM]\nA circled \\frac{1}{2} is written on the page.\n[/DIAGRAM]"
    )
    assert looks_like_student_work(blob) is False


def test_looks_like_student_work_true_for_text_math():
    blob = "[TEXT]\nAns1. 1+1=2 , 1+2=3\n[/TEXT]\n[DIAGRAM]\npolyline\n[/DIAGRAM]"
    assert looks_like_student_work(blob) is True


def test_dedupe_midpoint_whitespace_normalized():
    # Single-line mirror where halves match after whitespace collapse.
    # "ab c" + "a bc" → collapse equal; midpoint at len//2.
    first = "ab c"
    second = "a bc"
    blob = first + second
    assert len(blob) % 2 == 0
    assert dedupe_text(blob) == first


def test_dedupe_exact_midpoint_still_works():
    assert dedupe_text("hellohello") == "hello"


def test_has_diagram_answer():
    assert has_diagram_answer(SAMPLE_DIAGRAM_HALF) is True
    assert has_diagram_answer("[TEXT]\nx=1\n[/TEXT]") is False
    assert has_diagram_answer("[DIAGRAM]\n\n[/DIAGRAM]") is False
    assert has_diagram_answer("plain text") is False


def test_parse_q_attribute_and_round_trip():
    raw = (
        "[TEXT q=1]\nAns1. 1+1=2\n[/TEXT]\n"
        "[DIAGRAM q=4]\nA polyline.\n[/DIAGRAM]\n"
        "[TEXT q=?]\nunattributed work\n[/TEXT]\n"
        "[TEXT]\nlegacy untagged-attr block\n[/TEXT]"
    )
    blocks = parse_answer_sheet_ocr_blocks(raw)
    tagged = [b for b in blocks if b.kind != "raw"]
    assert [b.q for b in tagged] == ["1", "4", None, None]
    rendered = render_answer_sheet_ocr_blocks(blocks)
    assert "[TEXT q=1]" in rendered
    assert "[DIAGRAM q=4]" in rendered
    # q=? and absent attribution both render as plain tags.
    assert "q=?" not in rendered


def test_prepare_preserves_q_attribute_through_cleaning():
    raw = (
        "[TEXT q=2]\nAns2. bare 3/4 here\n[/TEXT]\n"
        "[DIAGRAM q=5]\ncircled \"1/2\" stays prose\n[/DIAGRAM]"
    )
    cleaned = prepare_answer_sheet_ocr_for_extraction(raw)
    assert "[TEXT q=2]" in cleaned
    assert "[DIAGRAM q=5]" in cleaned
    assert r"\frac{3}{4}" in cleaned
    assert '"1/2" stays prose' in cleaned
