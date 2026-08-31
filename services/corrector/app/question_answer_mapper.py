"""Map published questions to extracted student answers.

Priority-ordered matching ladder (one-to-one; claimed items become
unavailable to later rungs):

1. exact normalized question number
2. exact normalized question label
3. roman<->arabic subpart variant (``3(i)`` <-> ``3(1)``), unambiguous only
4. consistent integer offset across the sheet (student misnumbering)
5. content rescue: grounding overlap between item work and the question's slice
6. parent-item fallback for subparts (all work written under ``3.``)
7. OCR slice fallback
8. no-attempt (verified when extraction confidence is 0.0)

Rungs 3-7 cap extraction confidence at 0.6 — below Nest's 0.65 needsReview
threshold — so every non-exact match is teacher-reviewable.
"""

from __future__ import annotations

import logging
import re
from collections import Counter

from app.answer_slicer import remap_slices_to_gradable_questions
from app.extraction_validator import GROUNDING_THRESHOLD, grounding_score
from app.schemas import (
    ExtractedQuestion,
    ExtractedStudentAnswer,
    MatchedQuestionAnswer,
    QuestionOnlySetup,
)
from app.utils import (
    format_question_text,
    normalize_question_number,
    should_remap_answer_slices,
)

logger = logging.getLogger(__name__)

# Non-exact matches and slice fallbacks stay below Nest's 0.65 review bar.
NON_EXACT_CONFIDENCE_CAP = 0.6
_MAX_OFFSET = 3

_ROMAN_TO_ARABIC = {
    "i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5,
    "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10,
}
_ARABIC_TO_ROMAN = {str(value): roman for roman, value in _ROMAN_TO_ARABIC.items()}
_SUBPART_KEY_RE = re.compile(r"^(\d+)([a-z]+|\d)$")
_PARENT_KEY_RE = re.compile(r"^(\d+)")


def _has_content(item: ExtractedStudentAnswer) -> bool:
    return bool(
        (item.studentWork or "").strip() or (item.studentAnswer or "").strip()
    )


def _subpart_variants(key: str) -> list[str]:
    """Roman<->arabic equivalents of a subpart key: 3i <-> 31."""
    match = _SUBPART_KEY_RE.match(key)
    if not match:
        return []
    parent, suffix = match.groups()
    variants: list[str] = []
    if suffix in _ROMAN_TO_ARABIC:
        variants.append(f"{parent}{_ROMAN_TO_ARABIC[suffix]}")
    if suffix in _ARABIC_TO_ROMAN:
        variants.append(f"{parent}{_ARABIC_TO_ROMAN[suffix]}")
    return [variant for variant in variants if variant != key]


def _parent_key(key: str) -> str | None:
    match = _PARENT_KEY_RE.match(key)
    if match and match.group(1) != key:
        return match.group(1)
    return None


def _marks_for_question(setup: QuestionOnlySetup, question_number: str) -> float:
    target = normalize_question_number(question_number)
    for mark in setup.marks:
        if normalize_question_number(mark.questionNumber) == target:
            return mark.maxMarks
    return 0.0


def _detect_offset(
    eligible_keys: set[str],
    available: dict[str, ExtractedStudentAnswer],
) -> dict[str, str] | None:
    """Find one consistent integer shift mapping unclaimed items onto questions.

    Only fires when at least two content-bearing unclaimed items exist and a
    single shift k (0 < |k| <= _MAX_OFFSET) maps every one of them onto an
    eligible question key. Returns {question_key: item_key} or None.
    """
    item_keys = [
        key for key, item in available.items() if key.isdigit() and _has_content(item)
    ]
    question_keys = {key for key in eligible_keys if key.isdigit()}
    if len(item_keys) < 2 or len(question_keys) < 2:
        return None

    valid_shifts: list[int] = []
    for shift in range(-_MAX_OFFSET, _MAX_OFFSET + 1):
        if shift == 0:
            continue
        targets = {str(int(key) - shift) for key in item_keys}
        if len(targets) == len(item_keys) and targets <= question_keys:
            valid_shifts.append(shift)
    if len(valid_shifts) != 1:
        return None
    shift = valid_shifts[0]
    return {str(int(key) - shift): key for key in item_keys}


def map_questions_to_answers(
    setup: QuestionOnlySetup,
    answers: list[ExtractedStudentAnswer],
    ocr_slices: dict[str, str] | None = None,
) -> list[MatchedQuestionAnswer]:
    slices = dict(ocr_slices or {})
    if slices and should_remap_answer_slices(setup.questions):
        slices = remap_slices_to_gradable_questions(slices, setup.questions)

    # Index items by key; on duplicates prefer the content-bearing one.
    available: dict[str, ExtractedStudentAnswer] = {}
    for item in answers:
        key = normalize_question_number(item.questionNumber)
        existing = available.get(key)
        if existing is None or (_has_content(item) and not _has_content(existing)):
            available[key] = item
    all_items_by_key = dict(available)

    question_keys = {
        normalize_question_number(question.questionNumber)
        for question in setup.questions
    }

    # Rungs 1-3: per-question claims in setup order.
    assignments: dict[int, tuple[ExtractedStudentAnswer, str]] = {}
    for index, question in enumerate(setup.questions):
        key = normalize_question_number(question.questionNumber)
        item = available.pop(key, None)
        if item is not None:
            assignments[index] = (item, "number")
            continue
        label_key = normalize_question_number(question.questionLabel)
        item = available.pop(label_key, None)
        if item is not None:
            assignments[index] = (item, "label")
            continue
        for variant in _subpart_variants(key):
            if variant in question_keys:
                continue
            item = available.pop(variant, None)
            if item is not None:
                assignments[index] = (item, "variant")
                break

    # Questions with no assignment, or assigned an empty item (e.g. a
    # coverage-guard filler), are eligible for the rescue rungs.
    def _eligible_indices() -> list[int]:
        return [
            index
            for index in range(len(setup.questions))
            if index not in assignments or not _has_content(assignments[index][0])
        ]

    def _key_for(index: int) -> str:
        return normalize_question_number(setup.questions[index].questionNumber)

    # Rung 4: consistent integer offset.
    eligible = _eligible_indices()
    offset_map = _detect_offset({_key_for(i) for i in eligible}, available)
    if offset_map:
        for index in eligible:
            item_key = offset_map.get(_key_for(index))
            if item_key is not None:
                item = available.pop(item_key)
                assignments[index] = (item, "offset")

    # Rung 5: content rescue against the question's OCR slice.
    scored_pairs: list[tuple[float, int, str]] = []
    for index in _eligible_indices():
        slice_text = (slices.get(_key_for(index)) or "").strip()
        if not slice_text:
            continue
        for item_key, item in available.items():
            work = (item.studentWork or "").strip()
            if not work:
                continue
            score = grounding_score(work, slice_text)
            if score >= GROUNDING_THRESHOLD:
                scored_pairs.append((score, index, item_key))
    scored_pairs.sort(key=lambda pair: pair[0], reverse=True)
    for score, index, item_key in scored_pairs:
        if item_key not in available:
            continue
        if index in assignments and _has_content(assignments[index][0]):
            continue
        assignments[index] = (available.pop(item_key), "content")

    # Rung 6: parent-item fallback for subparts. The parent item is shared
    # across subparts (not claimed); the marker is instructed to mark only
    # the work relevant to each specific subpart.
    shared_parent_keys: set[str] = set()
    for index in _eligible_indices():
        key = _key_for(index)
        parent = _parent_key(key)
        if parent is None or parent in question_keys:
            continue
        parent_item = all_items_by_key.get(parent)
        if parent_item is None or not (parent_item.studentWork or "").strip():
            continue
        shared = parent_item.model_copy(update={"studentAnswer": None})
        assignments[index] = (shared, "parent")
        shared_parent_keys.add(parent)

    # Build outputs (rungs 7-8 inline).
    matched: list[MatchedQuestionAnswer] = []
    matched_by_counts: Counter[str] = Counter()
    for index, question in enumerate(setup.questions):
        key = normalize_question_number(question.questionNumber)
        slice_text = slices.get(key)
        max_marks = _marks_for_question(setup, question.questionNumber)
        common = {
            "index": index,
            "questionNumber": question.questionNumber,
            "questionLabel": question.questionLabel,
            "question": format_question_text(question.passage, question.question),
            "passage": question.passage,
            "orBranches": question.orBranches,
            "hasInternalChoice": bool(question.hasInternalChoice or question.orBranches),
            "maxMarks": max_marks,
            "classLevel": setup.classLevel,
            "subject": setup.subject,
            "ocrSliceText": slice_text,
            "solution": question.solution,
            "referenceImages": list(question.referenceImages or []),
        }

        assignment = assignments.get(index)
        if assignment is not None:
            item, matched_by = assignment
            work = item.studentWork
            answer_text = item.studentAnswer
            confidence = item.confidence
            if matched_by not in ("number", "label"):
                confidence = min(confidence, NON_EXACT_CONFIDENCE_CAP)
            has_content = bool(
                (work or "").strip() or (answer_text or "").strip()
            )
            if not has_content and slice_text and slice_text.strip():
                # Matched item is empty but the slice under this question's
                # header shows work: use it at review-level confidence.
                work = slice_text.strip()
                confidence = NON_EXACT_CONFIDENCE_CAP
                has_content = True
            matched_by_counts[matched_by] += 1
            matched.append(
                MatchedQuestionAnswer(
                    **common,
                    studentWork=work,
                    studentAnswer=answer_text,
                    hasStudentWork=has_content,
                    extractionConfidence=confidence,
                    noAttempt=not has_content,
                    matchedBy=matched_by,
                )
            )
        elif slice_text and slice_text.strip():
            matched_by_counts["slice"] += 1
            matched.append(
                MatchedQuestionAnswer(
                    **common,
                    studentWork=slice_text.strip(),
                    hasStudentWork=True,
                    extractionConfidence=NON_EXACT_CONFIDENCE_CAP,
                    noAttempt=False,
                    matchedBy="slice",
                )
            )
        else:
            matched_by_counts["none"] += 1
            matched.append(
                MatchedQuestionAnswer(
                    **common,
                    noAttempt=True,
                    matchedBy="none",
                )
            )

    unmatched_items = [
        key
        for key, item in available.items()
        if _has_content(item) and key not in shared_parent_keys
    ]
    if unmatched_items:
        logger.warning(
            "map_questions_to_answers: %d extracted item(s) matched no question: %s",
            len(unmatched_items),
            unmatched_items,
        )
    logger.info(
        "map_questions_to_answers: matchedByCounts=%s unmatchedItems=%d",
        dict(matched_by_counts),
        len(unmatched_items),
    )
    return matched
