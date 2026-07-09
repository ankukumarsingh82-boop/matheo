from __future__ import annotations

from app.case_study_passage import fill_case_study_passages
from app.llm import structured
from app.schemas import QuestionExtractResult
from app.utils import (
    is_title_or_header_question,
    normalize_question_text,
    prepare_question_paper_ocr_for_extraction,
    restructure_case_studies,
)

QUESTION_EXTRACT_PROMPT = """Split this OCR text from a CBSE maths question paper into every distinct question.

LaTeX formatting rules:
- Preserve mathematical notation using LaTeX where possible.
- Use \\( ... \\) for inline math and \\[ ... \\] for display math.
- Do not use raw $...$ or $$...$$ delimiters.
- Use valid KaTeX-compatible syntax.
- MCQ options: put each option in its own \\( ... \\) span separated by \\qquad; never wrap all options in one delimiter block.
- Every \\text{{...}} must have balanced braces; never emit \\text{{a}} }} with a stray closing brace.
- Keep JSON valid.

Return JSON only:
{{
  "items": [
    {{
      "questionNumber": "1",
      "questionLabel": "Q1",
      "question": "full problem statement",
      "passage": null,
      "confidence": 0.9
    }}
  ]
}}

Rules:
- One item per distinct numbered/lettered question (1), 2), Q1, a), b), etc.).
- Preserve reading order.
- Copy question text verbatim from OCR; do not paraphrase or simplify math.
- If OCR duplicates plain text and LaTeX, keep the LaTeX-delimited version only.
- Greek symbols: use \\pi not bare n or pi (e.g. sin π → \\(\\sin\\pi\\), never sin n).
- Nested exponents: preserve superscripts exactly (e.g. e^{{x^{{n}}}} not e^{{x/n}}).
- Roots: use \\sqrt{{expression}} not a bare radicand when a radical is shown.
- Fractions: use \\frac{{numerator}}{{denominator}}; preserve orientation.
- Do not include answer lines or solution hints — questions only.
- Do not merge unrelated sub-questions.
- Do not include file names or "File 1" labels in question text.
- Do NOT create items for exam headers: school name, address, mobile number, "m.m" / max marks, or test title blocks (e.g. "INNOVATION MATHEMATICS", "Test (Differentiation)").
- The first item must be the first actual math question (usually numbered 1. on the paper).

Case Study / passage-based questions (when present):
- The introductory passage is NOT a question. Do NOT create an item for the passage alone.
- Put ALL text before the first sub-part in the "passage" field: scenario paragraph AND directive lines (e.g. "Based on the above, answer the following").
- Each sub-part item must have only the sub-question in "question", not the passage.
- Preserve sub-part labels exactly: (i), (ii), (a), (b), etc.
- Never leave "passage" null when a case-study block exists in the OCR.

OCR text:
{question_paper_ocr}"""


async def extract_questions(question_paper_ocr: str) -> QuestionExtractResult:
    cleaned_ocr = prepare_question_paper_ocr_for_extraction(question_paper_ocr)
    prompt = QUESTION_EXTRACT_PROMPT.format(question_paper_ocr=cleaned_ocr)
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
    for index, item in enumerate(result.items, start=1):
        number = str(index)
        item.questionNumber = number
        item.questionLabel = f"Q{number}"
    return result
