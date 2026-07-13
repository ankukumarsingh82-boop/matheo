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
    """Regression: bare `{}` in OCR text caused IndexError during str.format()."""
    rendered = format_prompt_template(
        "Work: {student_work}",
        student_work="set notation {} appeared in OCR",
    )
    assert rendered == "Work: set notation {} appeared in OCR"
