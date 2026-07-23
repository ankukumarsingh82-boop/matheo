from __future__ import annotations

import json

from app.fidelity_policy import FIDELITY_POLICY_PROMPT
from app.llm import structured
from app.schemas import AnswerExtractResult, ExtractedQuestion
from app.trace import get_trace_label, trace_label
from app.utils import format_prompt_template, normalize_extraction

ANSWER_EXTRACT_PROMPT = """Split this OCR text from a CBSE maths answer sheet into per-question student work.
The OCR text has already been cleaned and math-repaired for symbols such as \\pi — do not re-corrupt them.

""" + FIDELITY_POLICY_PROMPT + """

FIDELITY (most important):
- Transcribe the student's attempt as written in the OCR, line by line. Do not correct content algebra,
  operators, signs, variables, or unfinished steps.
- Known questions are for pairing only — never as an answer key. Never rewrite student work to match the question paper.
- Preserve genuine CONTENT mistakes and mid-solution transitions (e.g. OCR has a+bx then later a-bx → keep both;
  never homogenize to one form because it appears more often).
- Allowed edits only:
  (1) LaTeX formatting / delimiters;
  (2) CHANNEL (lookalike) glyph repairs (e.g. rare q that is clearly a; 1og → log).
- Forbidden: flipping content signs/operators; using token frequency to pick a form; inventing narrative not
  present in OCR ("Start with…", "So the student wrote…", "Hence…"); completing or "fixing" the student's math.
- Prefer copying OCR math lines over paraphrasing. When unsure whether something is a student content error
  vs OCR channel misread, prefer the OCR literal and lower confidence.

LaTeX formatting rules:
- Preserve mathematical notation using LaTeX where possible.
- Use \\( ... \\) for inline math and \\[ ... \\] for display math.
- Greek letters: π → \\(\\pi\\). Never substitute π with digit 2 or letter n.
- Never put \\\\ immediately before \\) or \\]; each \\(...\\) block must contain valid KaTeX only.
- Use \\log x or \\ln x — never \\log \\x or other invalid commands.
- Plain labels (S.B.S, D.B.S, proved, option (b)) should use \\text{{...}} with balanced braces, or stay outside math delimiters.
- Do not use raw $...$ or $$...$$ delimiters.
- Use valid KaTeX-compatible syntax.
- Keep JSON valid.

Return JSON only:
{{
  "items": [
    {{
      "questionNumber": "1",
      "questionLabel": "Q1",
      "question": "question text if known, else inferred or null",
      "studentWork": "all visible working for this question, or null",
      "studentAnswer": "final answer line if visible, else null",
      "hasStudentWork": true,
      "confidence": 0.85
    }}
  ]
}}

Rules:
- Pair each answer/work block with the question it belongs to by number/label.
- Pages may be mixed: answer before question, continuation across files, half-written work.
- Combine continuation work across files in logical mathematical order.
- hasStudentWork = false when no attempt is visible for that question.
- For MCQs / circled options, put the selected option letter (A/B/C/D) in studentAnswer when visible.
- If OCR contains SELECTED: B (or CIRCLED: C), map that to studentAnswer.
- If the student writes the option value instead of the letter (e.g. x = 2 rather than B), put that value in studentAnswer.
- Preserve leading minus signs on coefficients and all superscripts/exponents (e.g. -3a, cos^{{2}}, cos²) — never drop or simplify them.
- Preserve logarithm steps verbatim (log, ln, "taking log on both sides") — never omit or corrupt them.
- Do not copy the question into studentWork — only the student's attempt.
- If only worked answers are visible with no question numbers, infer pairing from order and content.
- OCR may duplicate plain text and LaTeX — keep the clearest LaTeX form of what the student wrote, without changing the math.
- Set confidence below 0.8 when pairing or symbol reading is uncertain.

Known questions from question paper (for pairing only — not an answer key; may be empty):
{questions_json}

Supplied student answer override (may be empty):
{student_answer_override}

Scanner anchors — question headers detected by a simple regex scan of the OCR.
They may be incomplete or wrong; verify them against the OCR text and correct them.
Do NOT assume they are complete — questions may have work without a detected anchor:
{slice_hints}

Answer sheet OCR text:
{answer_sheet_ocr}"""


async def extract_answers(
    answer_sheet_ocr: str,
    questions: list[ExtractedQuestion] | None = None,
    student_answer_override: str | None = None,
    slice_hints: str | None = None,
) -> AnswerExtractResult:
    # Exclude model solutions: the extractor must transcribe what the student
    # wrote, never be primed with the correct answer.
    questions_json = json.dumps(
        [q.model_dump(exclude={"solution"}) for q in (questions or [])],
        ensure_ascii=False,
    )
    prompt = format_prompt_template(
        ANSWER_EXTRACT_PROMPT,
        questions_json=questions_json,
        student_answer_override=student_answer_override or "",
        slice_hints=slice_hints or "(none)",
        answer_sheet_ocr=answer_sheet_ocr,
    )
    with trace_label(get_trace_label() or "extract"):
        result = await structured(prompt, AnswerExtractResult)

    normalized_items = []
    for item in result.items:
        if (
            student_answer_override
            and not item.studentAnswer
            and len(result.items) == 1
        ):
            item.studentAnswer = student_answer_override
        normalized_items.append(normalize_extraction(item))
        if item.studentWork and not item.llmStudentWork:
            normalized_items[-1] = normalized_items[-1].model_copy(
                update={"llmStudentWork": item.studentWork}
            )

    result.items = normalized_items
    return result
