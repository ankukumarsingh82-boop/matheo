from __future__ import annotations

import re

from app.schemas import ExtractedQuestion
from app.utils import (
    _has_subpart_label,
    _parent_question_number,
    _SUBPART_RE,
    dedupe_text,
    normalize_question_text,
    question_number_header_pattern,
)


def _first_subpart_label(question: ExtractedQuestion) -> str | None:
    combined = f"{question.questionNumber} {question.questionLabel}"
    match = _SUBPART_RE.search(combined)
    if match:
        return match.group(0)
    return None


def extract_passage_from_ocr(
    ocr_text: str,
    parent_number: str,
    first_subpart_label: str,
) -> str | None:
    """Slice OCR between parent question header and first sub-part label."""
    if not ocr_text or not parent_number or not first_subpart_label:
        return None

    header_re = question_number_header_pattern(parent_number)
    header_match = header_re.search(ocr_text)
    if not header_match:
        return None

    start = header_match.end()
    subpart_re = re.compile(
        rf"{re.escape(first_subpart_label)}(?=\s|$|[:\.])",
        re.IGNORECASE,
    )
    subpart_match = subpart_re.search(ocr_text, start)
    if not subpart_match:
        return None

    passage = ocr_text[start : subpart_match.start()].strip()
    passage = re.sub(r"^[\s:\-–—]+", "", passage)
    passage = passage.strip()

    if len(passage) < 40:
        return None
    if _SUBPART_RE.search(passage):
        return None
    return passage


def fill_case_study_passages(
    questions: list[ExtractedQuestion],
    ocr_text: str,
) -> list[ExtractedQuestion]:
    """Populate empty passage fields from OCR for case-study sub-parts."""
    if not questions or not ocr_text:
        return questions

    result = [question.model_copy(deep=True) for question in questions]
    by_parent: dict[str, list[int]] = {}
    for index, question in enumerate(result):
        parent = _parent_question_number(question.questionNumber)
        by_parent.setdefault(parent, []).append(index)

    for parent, indices in by_parent.items():
        subpart_indices = [
            i
            for i in indices
            if _has_subpart_label(result[i].questionNumber, result[i].questionLabel)
        ]
        if len(subpart_indices) < 2:
            continue

        if all(result[i].passage for i in subpart_indices):
            continue

        first_label = _first_subpart_label(result[subpart_indices[0]])
        if not first_label:
            continue

        passage = extract_passage_from_ocr(ocr_text, parent, first_label)
        if not passage:
            continue

        normalized, _ = normalize_question_text(passage)
        for idx in subpart_indices:
            if not result[idx].passage:
                result[idx].passage = dedupe_text(normalized)
                result[idx].confidence = min(result[idx].confidence, 0.8)

    return result
