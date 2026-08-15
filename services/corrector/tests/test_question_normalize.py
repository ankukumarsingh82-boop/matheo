"""Unit tests for question text normalization."""

from pathlib import Path

from app.schemas import ExtractedQuestion
from app.utils import (
    dedupe_text,
    normalize_question_text,
    prepare_question_paper_ocr_for_extraction,
    restructure_case_studies,
    strip_file_wrappers,
)

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "question_ocr_samples"


def _sample(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def test_pi_confusion_repair():
    text, repaired = normalize_question_text("Find sin n when n = 0")
    assert repaired
    assert r"\pi" in text
    assert "sin n" not in text.lower()


def test_unicode_pi_repair():
    text, repaired = normalize_question_text("Area = πr^2")
    assert repaired
    assert r"\pi" in text


def test_trig_pi_word_repair():
    text, repaired = normalize_question_text("Evaluate cos pi / 2")
    assert repaired
    assert r"\pi" in text


def test_nested_exponent_repair():
    text, repaired = normalize_question_text("Integrate e^(x^3) dx")
    assert repaired
    assert "x^{3}" in text or "x^{" in text
    assert "e^{" in text


def test_sqrt_repair():
    text, repaired = normalize_question_text("If |a| = √3")
    assert repaired
    assert r"\sqrt{3}" in text


def test_sqrt_paren_repair():
    text, repaired = normalize_question_text("magnitude is sqrt(6)")
    assert repaired
    assert r"\sqrt{6}" in text


def test_bare_fraction_repair():
    text, repaired = normalize_question_text("Prove sinx/1+cosx")
    assert repaired
    assert r"\frac" in text


def _inline_delimiters_balanced(text: str) -> bool:
    return text.count(r"\(") == text.count(r"\)")


def test_stray_text_brace_repair():
    snippet = r"\(\text{a} } -1 \qquad \text{b} } 0\)"
    text, repaired = normalize_question_text(snippet)
    assert repaired
    assert r"\text{a} }" not in text
    # Labels stay outside math so only the expression is wrapped.
    assert r"\text{a} \(-1\)" in text
    assert r"\text{b} \(0\)" in text
    assert _inline_delimiters_balanced(text)


def test_stray_text_brace_repair_inside_nested_wraps():
    """The corrector also emits each option double-wrapped."""
    snippet = r"\(\(\text{a} } -x \le -7\)\) \qquad \(\(\text{b} } -x \ge -7\)\)"
    text, _ = normalize_question_text(snippet)
    assert r"\text{a} }" not in text
    assert r"\text{b} }" not in text
    assert r"\text{a} \(-x \le -7\)" in text
    assert r"\text{b} \(-x \ge -7\)" in text
    assert _inline_delimiters_balanced(text)


def test_stray_brace_after_closed_label_span():
    """`\\(\\text{a}\\) }` — the label span closes before the stray brace."""
    snippet = r"\(\text{a}\) } -x < -7 \qquad \(\text{b}\) } -x \le -7"
    text, _ = normalize_question_text(snippet)
    assert "}" not in text.replace(r"\text{a}", "").replace(r"\text{b}", "")
    assert r"\text{a} \(-x < -7\)" in text
    assert r"\text{b} \(-x \le -7\)" in text
    assert _inline_delimiters_balanced(text)


def test_nested_stem_wrap_keeps_inner_closers():
    """Peeling a per-chunk wrap must not steal the closer of an inner span."""
    snippet = r"\(If \(x < 7\), then\) \qquad \(\( (a) -x < -7\)\) \qquad \(\( (b) -x \le -7\)\)"
    text, _ = normalize_question_text(snippet)
    assert r"\(If \(x < 7\), then\)" in text
    assert r"(a) \(-x < -7\)" in text
    assert r"(b) \(-x \le -7\)" in text
    assert _inline_delimiters_balanced(text)
    assert not text.rstrip().endswith(r"\(")


def test_question_paper_ocr_repair():
    snippet = r"\(\text{a} } -1 \qquad \text{b} } 0\)"
    prepared = prepare_question_paper_ocr_for_extraction(f"File 1: paper.pdf\n{snippet}")
    assert "File 1:" not in prepared
    assert r"\text{a} }" not in prepared
    assert r"\text{a} \(-1\)" in prepared


def test_bare_trig_repair():
    text, repaired = normalize_question_text("sinx + cosx")
    assert repaired
    assert r"\sin" in text
    assert r"\cos" in text


def test_dollar_delimiter_repair():
    text, repaired = normalize_question_text("If $x^2$ then stop")
    assert repaired
    assert r"\(x^2\)" in text


def test_mcq_paren_options_repair():
    snippet = r"(a) 1 \qquad (b) 0 \qquad (c) x^2 \qquad (d) 1"
    text, repaired = normalize_question_text(snippet)
    assert repaired
    assert r"(a) \(1\)" in text
    assert r"(b) \(0\)" in text
    assert _inline_delimiters_balanced(text)


def test_dedupe_text():
    assert dedupe_text("a\na\nb") == "a\nb"
    snippet = _sample("duplicated_lines.txt")
    deduped = dedupe_text(snippet)
    assert deduped.count("Q4.") == 1


def test_strip_file_wrappers():
    snippet = _sample("file_wrapper_strip.txt")
    stripped = strip_file_wrappers(snippet)
    assert "File 1:" not in stripped
    assert "Evaluate" in stripped


def test_prepare_question_paper_ocr_for_extraction():
    snippet = _sample("file_wrapper_strip.txt")
    prepared = prepare_question_paper_ocr_for_extraction(snippet)
    assert "File 1:" not in prepared


def test_golden_pi_confusion_fixture():
    snippet = _sample("q11_pi_confusion.txt")
    text, repaired = normalize_question_text(snippet)
    assert repaired
    assert r"\pi" in text


def test_golden_q04_fixture_detects_exponent_form():
    snippet = _sample("q04_exponent_wrong.txt")
    text, _ = normalize_question_text(snippet)
    assert "e^{" in text or "e^(" in text


def test_restructure_case_study_moves_passage():
    passage = _sample("q23_case_study_passage.txt").strip()
    subparts = _sample("q23_case_study_subparts.txt").strip().splitlines()
    questions = [
        ExtractedQuestion(
            questionNumber="23(i)",
            questionLabel="Q23(i)",
            question=passage,
            confidence=0.9,
        ),
        ExtractedQuestion(
            questionNumber="23(ii)",
            questionLabel="Q23(ii)",
            question=subparts[1].strip(),
            confidence=0.9,
        ),
    ]
    result = restructure_case_studies(questions)
    assert all(q.passage == passage for q in result)
    assert result[0].question == "" or result[0].question != passage


def test_normalize_question_text_leaves_markdown_tables_intact():
    src = (
        "Complete the table.\n"
        "[TABLE]\n"
        "| Sweet | Tally Marks | Number |\n"
        "| --- | --- | --- |\n"
        r"| Jalebi | \|\|\|\|/ | 6 |"
        "\n"
        "| Barfi | ●●● | ______ |\n"
        "[/TABLE]\n"
        "Find the missing value."
    )
    text, _ = normalize_question_text(src)
    assert "[TABLE]" in text
    assert r"\|\|\|\|/" in text
    assert "●●●" in text
    assert "______" in text
    assert "| Sweet | Tally Marks | Number |" in text
