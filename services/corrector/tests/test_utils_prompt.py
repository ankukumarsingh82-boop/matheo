from app.answer_extractor import ANSWER_EXTRACT_PROMPT
from app.utils import format_prompt_template


def test_format_prompt_template_with_latex_braces():
    template = "Q: {question}\nWork: {student_work}"
    rendered = format_prompt_template(
        template,
        question="Find value",
        student_work=r"\frac{d}{dx}\left\{\frac{1}{x}\right\}",
    )
    assert "Find value" in rendered
    assert rendered.endswith(r"\frac{d}{dx}\left\{\frac{1}{x}\right\}")


def test_format_prompt_template_with_empty_brace_pair():
    """Regression: bare `{}` in OCR text must not crash prompt rendering."""
    rendered = format_prompt_template(
        "Work: {student_work}",
        student_work="set notation {} appeared in OCR",
    )
    assert rendered == "Work: set notation {} appeared in OCR"


def test_answer_extract_prompt_survives_ellipsis_and_latex_ocr():
    """Regression: `\\text{...}` + LaTeX OCR used to break str.format()."""
    rendered = format_prompt_template(
        ANSWER_EXTRACT_PROMPT,
        questions_json='[{"questionNumber":"1"}]',
        student_answer_override="",
        slice_hints="(none)",
        answer_sheet_ocr=r"4. \frac{dy}{dx}=\frac{1}{x} and empty {}",
    )
    assert r"\text{...}" in rendered
    assert r"\frac{dy}{dx}" in rendered
    assert '"items"' in rendered
    assert "{questions_json}" not in rendered
    assert "{slice_hints}" not in rendered
    assert "{answer_sheet_ocr}" not in rendered
