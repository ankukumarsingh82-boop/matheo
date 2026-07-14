from __future__ import annotations

import json
import os

from app.case_study_passage import fill_case_study_passages
from app.llm import structured
from app.prompts import QUESTION_EXTRACT_PROMPT, VALIDATION_PROMPT
from app.schemas import ExtractedQuestion, QuestionExtractResult
from app.utils import (
    format_prompt_template,
    is_title_or_header_question,
    normalize_question_text,
    prepare_question_paper_ocr_for_extraction,
    restructure_case_studies,
)

def _validation_enabled() -> bool:
    return os.getenv("WORKSHEET_VALIDATE_EXTRACT", "").lower() in ("1", "true", "yes")


async def validate_extracted_questions(
    question_paper_ocr: str,
    items: list[ExtractedQuestion],
) -> list[ExtractedQuestion]:
    if not items:
        return items

    extracted_json = json.dumps(
        [item.model_dump() for item in items],
        ensure_ascii=False,
    )
    prompt = format_prompt_template(
        VALIDATION_PROMPT,
        question_paper_ocr=question_paper_ocr,
        extracted_json=extracted_json,
    )
    result = await structured(prompt, QuestionExtractResult)

    validated_by_number = {
        (item.originalQuestionNumber or item.questionNumber): item for item in result.items
    }
    merged: list[ExtractedQuestion] = []
    for original in items:
        key = original.originalQuestionNumber or original.questionNumber
        updated = validated_by_number.get(key)
        if updated is None:
            merged.append(original)
            continue
        if not updated.originalQuestionNumber:
            updated.originalQuestionNumber = key
        if updated.confidence < 0.7:
            updated.validationIssues = [
                *updated.validationIssues,
                "Low validation confidence — review against source",
            ]
        merged.append(updated)
    return merged


async def extract_questions(question_paper_ocr: str) -> QuestionExtractResult:
    cleaned_ocr = prepare_question_paper_ocr_for_extraction(question_paper_ocr)
    prompt = format_prompt_template(
        QUESTION_EXTRACT_PROMPT,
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
        result.items = await validate_extracted_questions(cleaned_ocr, result.items)
    for index, item in enumerate(result.items, start=1):
        if not item.originalQuestionNumber:
            item.originalQuestionNumber = item.questionNumber
        number = str(index)
        item.questionNumber = number
        item.questionLabel = f"Q{number}"
    return result
