"""Tests for OCR fidelity guard: preserve student mistakes, allow glyph repairs."""

from app.answer_extractor import ANSWER_EXTRACT_PROMPT
from app.fidelity_guard import apply_fidelity_guard, apply_fidelity_to_work
from app.schemas import ExtractedQuestion, ExtractedStudentAnswer


def _q(number: str, question: str) -> ExtractedQuestion:
    return ExtractedQuestion(
        questionNumber=number,
        questionLabel=f"Q{number}",
        question=question,
        confidence=0.9,
    )


def _item(number: str, work: str, confidence: float = 0.9) -> ExtractedStudentAnswer:
    return ExtractedStudentAnswer(
        questionNumber=number,
        questionLabel=f"Q{number}",
        studentWork=work,
        studentAnswer=None,
        hasStudentWork=True,
        confidence=confidence,
    )


def test_prompt_contains_fidelity_rules():
    assert "Transcribe the student's attempt as written" in ANSWER_EXTRACT_PROMPT
    assert "never as an answer key" in ANSWER_EXTRACT_PROMPT
    assert "Preserve genuine student mistakes" in ANSWER_EXTRACT_PROMPT
    assert "prefer the OCR literal" in ANSWER_EXTRACT_PROMPT


def test_q4_consistent_abx_mistake_is_reverted():
    """OCR repeats a-bx; extract 'fixed' to a+bx to match the question → revert."""
    ocr = """
    y = x log(x/(a+bx))
    y = x [log x - log(a-bx)]
    dy/dx = x * d/dx[log x - log(a-bx)] + (log x - log(a-bx))
    dy/dx = 1 - x*(-b)/(a-bx) + (log x - log(a-bx))
    """
    extract = """
    Start with
    y = x log(x/(a+bx)) = x [log x - log(a+bx)]
    dy/dx = x * d/dx[log x - log(a+bx)] + (log x - log(a+bx))
    dy/dx = 1 - x*b/(a+bx) + (log x - log(a+bx))
    """
    question = r"If y = x\log(x/(a+bx)) then prove the identity"
    new_work, reverts, repairs, _ = apply_fidelity_to_work(extract, ocr, question)
    compact = new_work.replace(" ", "")
    assert "a-bx" in compact
    assert compact.count("a-bx") >= compact.count("a+bx")
    assert any(r.fromToken == "a+bx" and r.toToken == "a-bx" for r in reverts)
    assert not repairs or all(r.kept for r in repairs)


def test_q4_guard_on_merged_item():
    question = (
        r"If \(y = x\log\!\left(\frac{x}{a+bx}\right)\) then prove "
        r"\(x^3\frac{d^2y}{dx^2} = \left(x\frac{dy}{dx} - y\right)^2\)"
    )
    ocr_slice = (
        "y = x\\log\\left(\\frac{x}{a+bx}\\right)\n"
        "y = x\\big[\\log x - \\log(a-bx)\\big]\n"
        "D.B.S w.r.t x\n"
        "\\frac{dy}{dx} = x\\cdot \\frac{d}{dx}[\\log x - \\log(a-bx)] "
        "+ (\\log x - \\log(a-bx))\\frac{dx}{dx}\n"
        "\\frac{dy}{dx} = x\\cdot \\frac{1}{x} - \\frac{x\\cdot(-b)}{a-bx} "
        "+ (\\log x - \\log(a-bx))"
    )
    biased = (
        "Start with\n"
        "\\(y = x\\log\\left(\\frac{x}{a+bx}\\right) = x\\big[\\log x - \\log(a+bx)\\big]\\)\n"
        "\\(\\frac{dy}{dx} = x\\cdot \\frac{1}{x} - \\frac{x\\cdot b}{a+bx} "
        "+ (\\log x - \\log(a+bx))\\)"
    )
    items = [_item("4", biased)]
    questions = [_q("4", question)]
    merged, telemetry = apply_fidelity_guard(
        items, {"4": ocr_slice}, ocr_slice, questions
    )
    assert telemetry["fidelityReverts"] >= 1
    work = (merged[0].studentWork or "").replace(" ", "")
    assert "a-bx" in work
    assert merged[0].fidelityReverts
    assert any(e.toToken == "a-bx" for e in merged[0].fidelityReverts)


def test_q2_inconsistent_q_glyph_is_repaired_when_extract_keeps_q():
    """OCR mixed a/q; extract kept some q → guard repairs q→a."""
    ocr = """
    y = 1/(1+x^{a-b}+x^{c-b}) + 1/(1+x^{b-c}+x^{q-c}) + 1/(1+x^{b-a}+x^{c-a})
    y = x^b/(x^a+x^b+x^c) + x^c/(x^a+x^b+x^q) + x^a/(x^a+x^b+x^c)
    y = 1
    dy/dx = 0
    """
    extract = """
    y = 1/(1+x^{a-b}+x^{c-b}) + 1/(1+x^{b-c}+x^{q-c}) + 1/(1+x^{b-a}+x^{c-a})
    y = x^b/(x^a+x^b+x^c) + x^c/(x^a+x^b+x^q) + x^a/(x^a+x^b+x^c)
    y = 1
    dy/dx = 0
    """
    question = (
        r"If y = 1/(1+x^{a-b}+x^{c-b}) + 1/(1+x^{b-c}+x^{a-c}) "
        r"+ 1/(1+x^{c-a}+x^{b-a}) then dy/dx is"
    )
    new_work, reverts, repairs, _ = apply_fidelity_to_work(extract, ocr, question)
    assert "q" not in new_work.lower()
    assert "a-c" in new_work.replace(" ", "") or "^{a-c}" in new_work or "a" in new_work
    assert any(r.fromToken == "q" and r.toToken == "a" and r.kept for r in repairs)
    assert all(r.toToken != "q" for r in reverts)


def test_q2_guard_keeps_repaired_a():
    question = (
        r"If \(y = \frac{1}{1+x^{a-b}+x^{c-b}} + \frac{1}{1+x^{b-c}+x^{a-c}} "
        r"+ \frac{1}{1+x^{c-a}+x^{b-a}}\) then \(\frac{dy}{dx}\) is"
    )
    ocr_slice = (
        "y = \\frac{1}{1+x^{a-b}+x^{c-b}} + \\frac{1}{1+x^{b-c}+x^{q-c}} "
        "+ \\frac{1}{1+x^{b-a}+x^{c-a}}\n"
        "y = \\frac{x^b}{x^a+x^b+x^c} + \\frac{x^c}{x^a+x^b+x^q} "
        "+ \\frac{x^a}{x^a+x^b+x^c}\n"
        "y = 1\n"
        "\\frac{dy}{dx} = 0"
    )
    repaired = (
        "y = \\frac{1}{1+x^{a-b}+x^{c-b}} + \\frac{1}{1+x^{b-c}+x^{a-c}} "
        "+ \\frac{1}{1+x^{c-a}+x^{b-a}}\n"
        "y = \\frac{x^b}{x^a+x^b+x^c} + \\frac{x^c}{x^a+x^b+x^c} "
        "+ \\frac{x^a}{x^a+x^b+x^c}\n"
        "y = 1\n"
        "\\frac{dy}{dx} = 0"
    )
    items = [_item("2", repaired)]
    questions = [_q("2", question)]
    merged, telemetry = apply_fidelity_guard(
        items, {"2": ocr_slice}, ocr_slice, questions
    )
    work = merged[0].studentWork or ""
    assert "q" not in work
    assert "a" in work
    # Should not revert the handwriting repair back to q.
    assert not any(e.toToken == "q" for e in merged[0].fidelityReverts)
    assert telemetry["fidelityReverts"] == 0 or not any(
        e.toToken == "q" for e in merged[0].fidelityReverts
    )


def test_rare_confusable_glyph_repaired_when_extract_keeps_q():
    """Single OCR q, question uses a, extract kept q → repair to a."""
    ocr = "y = 1/(1+x^{q-b}+x^{c-b}) + 1/(1+x^{b-c}+x^{a-c})"
    extract = "y = 1/(1+x^{q-b}+x^{c-b}) + 1/(1+x^{b-c}+x^{a-c})"
    question = "If y = 1/(1+x^{a-b}+x^{c-b}) + 1/(1+x^{b-c}+x^{a-c})"
    new_work, reverts, repairs, _ = apply_fidelity_to_work(extract, ocr, question)
    assert "q" not in new_work.lower()
    assert "a-b" in new_work.replace(" ", "") or "^{a-b}" in new_work
    assert any(r.fromToken == "q" and r.toToken == "a" for r in repairs)
    assert not any(r.toToken == "q" for r in reverts)
