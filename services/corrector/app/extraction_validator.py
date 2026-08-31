"""Deterministic guards for the answer-separation stage.

Coverage guard: every published question must have an extraction item; missing
questions get one targeted LLM retry, then an explicit no-attempt item.

Grounding guard: extracted studentWork must actually appear in the OCR text
(character n-gram overlap). Ungrounded work is replaced by the OCR slice when
available and its confidence is capped so Nest flags it for teacher review
(needsReview threshold is 0.65).
"""

from __future__ import annotations

import logging
import re
from collections.abc import Awaitable, Callable

from app.schemas import ExtractedQuestion, ExtractedStudentAnswer
from app.utils import normalize_extraction, normalize_question_number

logger = logging.getLogger(__name__)

GROUNDING_NGRAM = 4
GROUNDING_THRESHOLD = 0.3
_MIN_NGRAMS_FOR_GUARD = 12

# LLM work failed grounding and was replaced by the OCR slice.
SLICE_REPLACEMENT_CONFIDENCE = 0.5
# LLM produced no work for this question; the OCR slice filled the gap.
SLICE_FILL_CONFIDENCE = 0.6

RetryFn = Callable[[str, list[ExtractedQuestion]], Awaitable[list[ExtractedStudentAnswer]]]


def _normalize_for_grounding(text: str) -> str:
    return re.sub(r"\s+", "", (text or "").lower())


def _ngrams(text: str, n: int = GROUNDING_NGRAM) -> set[str]:
    return {text[i : i + n] for i in range(len(text) - n + 1)}


def grounding_score(work: str | None, ocr_text: str | None) -> float:
    """Fraction of the work's character n-grams present in the OCR (1.0 = grounded).

    Very short work is not judged (returns 1.0) — a lone "6" or "B" produces
    too few n-grams to distinguish grounded from hallucinated.
    """
    work_normalized = _normalize_for_grounding(work or "")
    grams = _ngrams(work_normalized)
    if len(grams) < _MIN_NGRAMS_FOR_GUARD:
        return 1.0
    ocr_normalized = _normalize_for_grounding(ocr_text or "")
    if not ocr_normalized:
        return 0.0
    ocr_grams = _ngrams(ocr_normalized)
    return len(grams & ocr_grams) / len(grams)


def is_grounded(
    work: str | None,
    ocr_text: str | None,
    slice_text: str | None = None,
) -> bool:
    """Require full-sheet grounding; when a usable per-question slice exists, also require slice grounding."""
    if grounding_score(work, ocr_text) < GROUNDING_THRESHOLD:
        return False
    slice_work = (slice_text or "").strip()
    if not slice_work:
        return True
    slice_normalized = _normalize_for_grounding(slice_work)
    if len(_ngrams(slice_normalized)) < _MIN_NGRAMS_FOR_GUARD:
        return True
    return grounding_score(work, slice_work) >= GROUNDING_THRESHOLD


async def _default_retry(
    cleaned_ocr: str,
    missing: list[ExtractedQuestion],
    subject: str | None = None,
) -> list[ExtractedStudentAnswer]:
    from app.answer_extractor import extract_answers

    result = await extract_answers(cleaned_ocr, missing, subject=subject)
    return result.items


async def ensure_coverage(
    items: list[ExtractedStudentAnswer],
    cleaned_ocr: str,
    questions: list[ExtractedQuestion],
    retry_fn: RetryFn | None = None,
    subject: str | None = None,
) -> tuple[list[ExtractedStudentAnswer], bool]:
    """Guarantee one extraction item per published question.

    Missing questions get one targeted LLM retry (prompted with only the missing
    questions). Anything still missing becomes an explicit no-attempt item with
    confidence 0.0 — a true signal, distinct from a silently dropped question.
    """
    result = list(items)
    known = {normalize_question_number(item.questionNumber) for item in result}
    missing = [
        question
        for question in questions
        if normalize_question_number(question.questionNumber) not in known
    ]
    retried = False
    if missing:
        retried = True
        missing_numbers = [question.questionNumber for question in missing]
        logger.info("extract coverage retry for questions: %s", missing_numbers)
        try:
            if retry_fn is not None:
                retry_items = await retry_fn(cleaned_ocr, missing)
            else:
                retry_items = await _default_retry(cleaned_ocr, missing, subject=subject)
        except Exception:
            logger.exception("coverage retry failed; falling back to no-attempt items")
            retry_items = []
        missing_keys = {
            normalize_question_number(question.questionNumber) for question in missing
        }
        for item in retry_items:
            key = normalize_question_number(item.questionNumber)
            if key in missing_keys and key not in known:
                result.append(item)
                known.add(key)

    for question in questions:
        key = normalize_question_number(question.questionNumber)
        if key not in known:
            result.append(
                ExtractedStudentAnswer(
                    questionNumber=question.questionNumber,
                    questionLabel=question.questionLabel,
                    question=question.question,
                    studentWork=None,
                    studentAnswer=None,
                    hasStudentWork=False,
                    confidence=0.0,
                )
            )
            known.add(key)
    return result, retried


def apply_grounding_and_merge(
    items: list[ExtractedStudentAnswer],
    slices: dict[str, str],
    cleaned_ocr: str,
    questions: list[ExtractedQuestion],
) -> tuple[list[ExtractedStudentAnswer], int]:
    """Combine LLM items with OCR slices, preferring grounded LLM work.

    - Grounded LLM work is kept as-is (it is cleaner than raw slices).
    - Ungrounded LLM work is replaced by the slice when one exists and its
      confidence is capped at SLICE_REPLACEMENT_CONFIDENCE.
    - Questions where the LLM produced nothing but a slice exists are filled from
      the slice at SLICE_FILL_CONFIDENCE and normalized so MCQ markers such as
      "SELECTED: B" land in studentAnswer.
    Returns (merged items in published-question order, grounding failure count).
    """
    by_key: dict[str, ExtractedStudentAnswer] = {}
    for item in items:
        key = normalize_question_number(item.questionNumber)
        existing = by_key.get(key)
        if existing is None:
            by_key[key] = item
            continue
        existing_has_content = bool(
            (existing.studentWork or "").strip() or (existing.studentAnswer or "").strip()
        )
        item_has_content = bool(
            (item.studentWork or "").strip() or (item.studentAnswer or "").strip()
        )
        if item_has_content and not existing_has_content:
            by_key[key] = item

    question_keys = [normalize_question_number(q.questionNumber) for q in questions]
    grounding_failures = 0
    merged: list[ExtractedStudentAnswer] = []

    for question in questions:
        key = normalize_question_number(question.questionNumber)
        item = by_key.get(key)
        slice_work = (slices.get(key) or "").strip()
        if item is None:
            item = ExtractedStudentAnswer(
                questionNumber=question.questionNumber,
                questionLabel=question.questionLabel,
                question=question.question,
                studentWork=None,
                studentAnswer=None,
                hasStudentWork=False,
                confidence=0.0,
            )

        llm_work = (item.studentWork or "").strip()
        updates: dict[str, object] = {}
        slice_filled = False
        if llm_work and not item.llmStudentWork:
            updates["llmStudentWork"] = llm_work

        if llm_work:
            if not is_grounded(llm_work, cleaned_ocr, slice_work or None):
                grounding_failures += 1
                if slice_work:
                    updates["studentWork"] = slice_work
                    updates["hasStudentWork"] = True
                    slice_filled = True
                updates["confidence"] = min(item.confidence, SLICE_REPLACEMENT_CONFIDENCE)
        elif slice_work:
            updates["studentWork"] = slice_work
            updates["hasStudentWork"] = True
            updates["confidence"] = SLICE_FILL_CONFIDENCE
            slice_filled = True

        if updates:
            item = item.model_copy(update=updates)
        if slice_filled:
            capped_confidence = item.confidence
            item = normalize_extraction(item)
            if item.confidence > capped_confidence:
                item = item.model_copy(update={"confidence": capped_confidence})
        merged.append(item)

    for key, item in by_key.items():
        if key not in question_keys:
            merged.append(item)

    return merged, grounding_failures
