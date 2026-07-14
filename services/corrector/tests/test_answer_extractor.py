"""Regression tests for answer extract prompt formatting."""

from app.answer_extractor import ANSWER_EXTRACT_PROMPT


def test_answer_extract_prompt_format_accepts_latex_text_braces():
    """\\text{...} in the template must be doubled so str.format does not crash.

    Undoubled braces caused: Replacement index 0 out of range for positional args tuple
    during homework grading before any LLM call.
    """
    rendered = ANSWER_EXTRACT_PROMPT.format(
        questions_json="[]",
        student_answer_override="",
        slice_hints="- Q1: x = 4",
        answer_sheet_ocr="Q1\nstudent work with \\text{proved}",
    )
    assert "\\text{...}" in rendered
    assert "{questions_json}" not in rendered
    assert "{slice_hints}" not in rendered
    assert "- Q1: x = 4" in rendered
    assert "student work with \\text{proved}" in rendered
