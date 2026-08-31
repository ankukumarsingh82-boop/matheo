from __future__ import annotations

import json
import logging
import os
import re

from app.case_study_passage import fill_case_study_passages
from app.llm import structured
from app.or_choice import annotate_or_branches
from app.prompt_pack import prompts_for
from app.schemas import ExtractedQuestion, QuestionExtractResult
from app.utils import (
    format_prompt_template,
    inventoried_parent_numbers,
    is_title_or_header_question,
    normalize_question_text,
    prepare_question_paper_ocr_for_extraction,
    complete_truncated_subparts,
    ensure_top_level_question_coverage,
    parent_question_number,
    restructure_case_studies,
)

logger = logging.getLogger(__name__)

_PARENT_INT_RE = re.compile(r"^(\d+)$")


def _validation_enabled() -> bool:
    """Coverage validation defaults ON; set WORKSHEET_VALIDATE_EXTRACT=0 to disable."""
    raw = os.getenv("WORKSHEET_VALIDATE_EXTRACT", "1").strip().lower()
    return raw not in ("0", "false", "no", "off")


def _warn_parent_number_gaps(
    items: list[ExtractedQuestion],
    ocr_text: str | None = None,
    layout_text: str | None = None,
) -> None:
    """Log inventory parents missing from the extract (including trailing misses)."""
    present: set[int] = set()
    for item in items:
        raw = parent_question_number(item.originalQuestionNumber or item.questionNumber or "")
        match = _PARENT_INT_RE.match(raw.strip())
        if match:
            present.add(int(match.group(1)))
    missing: list[int]
    if ocr_text:
        inventory: set[int] = set()
        for number in inventoried_parent_numbers(ocr_text, layout_text):
            if number.isdigit():
                inventory.add(int(number))
        missing = sorted(inventory - present)
    else:
        if len(present) < 2:
            return
        lo, hi = min(present), max(present)
        missing = [n for n in range(lo, hi + 1) if n not in present]
    if missing:
        # uvicorn.error surfaces in `docker logs`; the module logger often does not.
        logging.getLogger("uvicorn.error").warning(
            "question paper extraction gap: missing parents %s", missing
        )


async def validate_extracted_questions(
    question_paper_ocr: str,
    items: list[ExtractedQuestion],
    subject: str | None = None,
) -> list[ExtractedQuestion]:
    if not items:
        return items

    extracted_json = json.dumps(
        [item.model_dump() for item in items],
        ensure_ascii=False,
    )
    prompt = format_prompt_template(
        prompts_for(subject).validation,
        question_paper_ocr=question_paper_ocr,
        extracted_json=extracted_json,
    )
    result = await structured(prompt, QuestionExtractResult)

    # Prefer validator output when it returns a full corrected list (may add missing Qs).
    if result.items:
        merged: list[ExtractedQuestion] = []
        seen: set[str] = set()
        for updated in result.items:
            key = updated.originalQuestionNumber or updated.questionNumber
            if not updated.originalQuestionNumber:
                updated.originalQuestionNumber = key
            if updated.confidence < 0.7:
                updated.validationIssues = [
                    *updated.validationIssues,
                    "Low validation confidence — review against source",
                ]
            merged.append(updated)
            seen.add(key)
        # Keep any original items the validator dropped without replacement.
        for original in items:
            key = original.originalQuestionNumber or original.questionNumber
            if key not in seen:
                merged.append(original)
        return merged
    return items


async def extract_questions(
    question_paper_ocr: str,
    layout_text: str | None = None,
    subject: str | None = None,
) -> QuestionExtractResult:
    cleaned_ocr = prepare_question_paper_ocr_for_extraction(question_paper_ocr)
    cleaned_layout = (
        prepare_question_paper_ocr_for_extraction(layout_text) if layout_text else None
    )
    prompt = format_prompt_template(
        prompts_for(subject).question_extract,
        question_paper_ocr=cleaned_ocr,
    )
    result = await structured(prompt, QuestionExtractResult)

    for item in result.items:
        item.question, repaired = normalize_question_text(item.question)
        if item.passage:
            item.passage, passage_repaired = normalize_question_text(item.passage)
            repaired = repaired or passage_repaired
        if repaired:
            item.confidence = min(item.confidence, 0.85)

    result.items = restructure_case_studies(result.items)
    result.items = fill_case_study_passages(result.items, cleaned_ocr)
    result.items = [
        item for item in result.items if not is_title_or_header_question(item)
    ]
    if _validation_enabled():
        result.items = await validate_extracted_questions(
            cleaned_ocr, result.items, subject=subject
        )
    result.items = ensure_top_level_question_coverage(
        cleaned_ocr,
        result.items,
        layout_text=cleaned_layout,
    )
    result.items = complete_truncated_subparts(
        cleaned_ocr,
        result.items,
        layout_text=cleaned_layout,
    )
    _warn_parent_number_gaps(
        result.items,
        ocr_text=cleaned_ocr,
        layout_text=cleaned_layout,
    )
    result.items = annotate_or_branches(result.items)
    for index, item in enumerate(result.items, start=1):
        if not item.originalQuestionNumber:
            item.originalQuestionNumber = item.questionNumber
        number = str(index)
        item.questionNumber = number
        item.questionLabel = f"Q{number}"
    return result
