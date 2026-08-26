from app.layout_pipeline import strip_fig_tokens_for_display


def test_strip_fig_question_mark_token() -> None:
    assert strip_fig_tokens_for_display("D) 6 cm\n[FIG_?]") == "D) 6 cm"


def test_strip_fig7_without_underscore() -> None:
    cleaned = strip_fig_tokens_for_display("as shown below: [FIG7] The length")
    assert "[FIG" not in cleaned.upper()
    assert "as shown below:" in cleaned
    assert "The length" in cleaned


def test_strip_standard_fig_token() -> None:
    cleaned = strip_fig_tokens_for_display("see [FIG_2] here")
    assert "[FIG" not in cleaned.upper()
    assert "see" in cleaned
    assert "here" in cleaned
