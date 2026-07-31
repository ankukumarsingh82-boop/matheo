"""Tests for the extraction coverage and grounding guards."""

import asyncio

from app.extraction_validator import (
    GROUNDING_THRESHOLD,
    SLICE_FILL_CONFIDENCE,
    SLICE_REPLACEMENT_CONFIDENCE,
    apply_grounding_and_merge,
    ensure_coverage,
    grounding_score,
)
from app.schemas import ExtractedQuestion, ExtractedStudentAnswer


def _q(number: str) -> ExtractedQuestion:
    return ExtractedQuestion(
        questionNumber=number,
        questionLabel=f"Q{number}",
        question=f"Problem {number}",
        confidence=0.9,
    )


def _item(number: str, work: str | None, confidence: float = 0.9, answer: str | None = None):
    return ExtractedStudentAnswer(
        questionNumber=number,
        questionLabel=f"Q{number}",
        studentWork=work,
        studentAnswer=answer,
        hasStudentWork=bool(work),
        confidence=confidence,
    )


OCR = "1. x + 3 = 7 so x = 4 by moving 3 across\n2. dy/dx = 2x sin x + x^2 cos x"


def test_grounding_score_high_for_verbatim_work():
    assert grounding_score("dy/dx = 2x sin x + x^2 cos x", OCR) >= GROUNDING_THRESHOLD


def test_grounding_score_low_for_hallucinated_work():
    invented = "y = mx + c with gradient m = 5, therefore the required line is y = 5x + 2"
    assert grounding_score(invented, OCR) < GROUNDING_THRESHOLD


def test_grounding_score_skips_very_short_work():
    assert grounding_score("x = 4", OCR) == 1.0
    assert grounding_score("B", "") == 1.0


def test_ensure_coverage_adds_no_attempt_items():
    async def no_retry(_ocr, _missing):
        return []

    items, retried = asyncio.run(
        ensure_coverage([_item("1", "x = 4")], OCR, [_q("1"), _q("2")], retry_fn=no_retry)
    )
    assert retried is True
    assert len(items) == 2
    filler = items[1]
    assert filler.questionNumber == "2"
    assert filler.hasStudentWork is False
    assert filler.confidence == 0.0


def test_ensure_coverage_uses_targeted_retry():
    retry_calls: list[list[str]] = []

    async def retry(_ocr, missing):
        retry_calls.append([q.questionNumber for q in missing])
        return [_item("2", "dy/dx = 2x sin x + x^2 cos x")]

    items, retried = asyncio.run(
        ensure_coverage([_item("1", "x = 4")], OCR, [_q("1"), _q("2")], retry_fn=retry)
    )
    assert retried is True
    assert retry_calls == [["2"]]
    assert any(
        item.questionNumber == "2" and item.hasStudentWork for item in items
    )


def test_ensure_coverage_rejects_retry_work_copied_from_another_question():
    """A page that was never uploaded must stay unattempted, not borrow work."""
    q35_work = (
        "Let the first term be a and common difference d. a + 9d = 25 and "
        "a + 4d = 15 so 5d = 10, d = 2 and a = 7. Sum of 20 terms = 520"
    )

    async def retry(_ocr, missing):
        return [_item(q.questionNumber, q35_work) for q in missing]

    items, _ = asyncio.run(
        ensure_coverage(
            [_item("35", q35_work)],
            f"35. {q35_work}",
            [_q("35"), _q("36")],
            retry_fn=retry,
        )
    )
    borrowed = next(item for item in items if item.questionNumber == "36")
    assert borrowed.hasStudentWork is False
    assert borrowed.confidence == 0.0


def test_ensure_coverage_keeps_genuinely_new_retry_work():
    async def retry(_ocr, missing):
        return [_item(q.questionNumber, "dy/dx = 2x sin x + x^2 cos x") for q in missing]

    items, _ = asyncio.run(
        ensure_coverage([_item("1", "x + 3 = 7 so x = 4")], OCR, [_q("1"), _q("2")], retry_fn=retry)
    )
    found = next(item for item in items if item.questionNumber == "2")
    assert found.hasStudentWork is True


def test_ensure_coverage_no_retry_when_complete():
    async def fail_retry(_ocr, _missing):
        raise AssertionError("retry must not run when coverage is complete")

    items, retried = asyncio.run(
        ensure_coverage(
            [_item("1", "x = 4"), _item("2", "dy/dx")],
            OCR,
            [_q("1"), _q("2")],
            retry_fn=fail_retry,
        )
    )
    assert retried is False
    assert len(items) == 2


def test_merge_keeps_grounded_llm_work():
    work = "dy/dx = 2x sin x + x^2 cos x"
    items = [_item("2", work, confidence=0.9)]
    # Slice must also contain the work when present (per-slice grounding).
    merged, failures = apply_grounding_and_merge(
        items, {"2": f"2. {work} (continued)"}, OCR, [_q("2")]
    )
    assert failures == 0
    assert merged[0].studentWork == work
    assert merged[0].confidence == 0.9


def test_merge_fails_when_slice_grounding_fails():
    """Full-sheet overlap is not enough if a focused slice contradicts the work."""
    work = "dy/dx = 2x sin x + x^2 cos x"
    items = [_item("2", work, confidence=0.9)]
    bad_slice = "raw slice text that is much longer than the llm work and unrelated"
    merged, failures = apply_grounding_and_merge(
        items, {"2": bad_slice}, OCR, [_q("2")]
    )
    assert failures == 1
    assert merged[0].studentWork == bad_slice
    assert merged[0].confidence <= SLICE_REPLACEMENT_CONFIDENCE


def test_merge_replaces_ungrounded_work_with_slice_and_caps_confidence():
    invented = "y = mx + c with gradient m = 5, therefore the required line is y = 5x + 2"
    items = [_item("1", invented, confidence=0.9)]
    slices = {"1": "x + 3 = 7 so x = 4 by moving 3 across"}
    merged, failures = apply_grounding_and_merge(items, slices, OCR, [_q("1")])
    assert failures == 1
    assert merged[0].studentWork == slices["1"]
    assert merged[0].confidence <= SLICE_REPLACEMENT_CONFIDENCE


def test_merge_caps_confidence_for_ungrounded_work_without_slice():
    invented = "y = mx + c with gradient m = 5, therefore the required line is y = 5x + 2"
    merged, failures = apply_grounding_and_merge(
        [_item("2", invented, confidence=0.9)], {}, OCR, [_q("2")]
    )
    assert failures == 1
    assert merged[0].confidence <= SLICE_REPLACEMENT_CONFIDENCE


def test_merge_fills_from_slice_and_parses_selected():
    items = [_item("1", None, confidence=0.7)]
    merged, failures = apply_grounding_and_merge(
        items, {"1": "SELECTED: B"}, "1. SELECTED: B", [_q("1")]
    )
    assert failures == 0
    assert merged[0].studentAnswer == "B"
    assert merged[0].confidence <= SLICE_FILL_CONFIDENCE


def test_merge_preserves_question_order_and_labels():
    items = [_item("2", "dy/dx = 2x sin x + x^2 cos x")]
    merged, _ = apply_grounding_and_merge(
        items, {"1": "x + 3 = 7 so x = 4 by moving 3 across"}, OCR, [_q("1"), _q("2")]
    )
    assert [item.questionNumber for item in merged] == ["1", "2"]
    assert merged[0].questionLabel == "Q1"
    assert merged[0].hasStudentWork is True
    assert merged[0].confidence <= SLICE_FILL_CONFIDENCE
