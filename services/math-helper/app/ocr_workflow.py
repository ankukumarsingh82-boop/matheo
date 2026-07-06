from __future__ import annotations

from pydantic import BaseModel, Field

from llm import structured


class WrongNoteExtraction(BaseModel):
    question: str = Field(min_length=1)
    studentWork: str | None = None
    studentAnswer: str | None = None
    hasStudentWork: bool = False
    confidence: float = 0.5


class WrongNoteExtractionList(BaseModel):
    items: list[WrongNoteExtraction] = Field(default_factory=list)


async def extract_wrong_note_pairs(
    ocr_text: str,
    supplied_question: str | None = None,
    supplied_student_answer: str | None = None,
) -> list[dict]:
    if supplied_question or supplied_student_answer:
        return [
            await extract_wrong_note_parts(
                ocr_text=ocr_text,
                supplied_question=supplied_question,
                supplied_student_answer=supplied_student_answer,
            )
        ]

    prompt = f"""
Split this OCR text from a CBSE maths upload into every distinct question and its matching student's working/answer.

LaTeX formatting rules:
- Preserve and normalize mathematical notation using LaTeX where possible.
- Use \\( ... \\) for inline math and \\[ ... \\] for display math in question, studentWork, and studentAnswer.
- Do not use raw $...$ or $$...$$ delimiters.
- Every expression containing fractions, powers, roots, matrices, cases, inequalities, equations, vectors, functions, limits, summations, or integrals must be inside valid LaTeX delimiters.
- Use valid KaTeX-compatible syntax only: powers as x^{{2}} or x^{{n}}, roots as \\sqrt{{x}}, fractions as \\frac{{a}}{{b}}, multiplication as \\times or \\cdot, and matrices as \\begin{{bmatrix}} ... \\end{{bmatrix}}.
- In matrix/cases/aligned environments, every row separator must be \\\\ and every alignment separator must be &. Do not leave bare table rows outside an environment.
- If the OCR contains both plain text math and LaTeX for the same expression, keep the valid LaTeX version and drop the plain duplicate.
- Before returning JSON, audit question, studentWork, and studentAnswer: no malformed LaTeX, no unmatched \\(, \\), \\[, \\], \\begin{{...}}, or \\end{{...}}, and no raw matrix/table rows such as "a & b \\\\ c & d" outside an environment.
- Keep JSON valid: LaTeX must stay inside normal JSON string values, with no markdown code fences.

Return JSON only:
{{
  "items": [
    {{
      "question": "one original problem statement",
      "studentWork": "the visible work for this problem, or null",
      "studentAnswer": "the final answer for this problem, or null",
      "hasStudentWork": true,
      "confidence": 0.8
    }}
  ]
}}

Rules:
- Return one item per distinct question/problem in the upload, preserving the visual/reading order from the OCR.
- Treat separately numbered/lettered prompts such as 1), 2), Q1, Q2, a), b), c) as separate items when each contains its own problem statement.
- Pair each answer/work block with the question it belongs to. Do not merge unrelated questions into one item.
- A page or PDF may contain multiple numbered questions, subquestions, and multiple answer blocks.
- OCR may contain the same math twice, once as plain text and once as LaTeX. Keep only the clearest version; do not duplicate equivalent equations in question, studentWork, or studentAnswer.
- Do not copy the question into studentWork. studentWork is only the student's attempted solution, rough work, final answer, teacher-marked solution, or answer lines for that same question.
- When a question has no visible student attempt, set studentWork and studentAnswer to null and hasStudentWork to false.
- If only worked answer sheets are visible, infer the most likely question for each worked answer where possible.
- Do not include artificial labels such as "File 1" or filenames in question, studentWork, or studentAnswer.
- Preserve mathematical notation as much as possible, using the LaTeX rules above.
- If there is only one problem, return exactly one item.

OCR text:
{ocr_text}
"""

    try:
        result = await structured(prompt, WrongNoteExtractionList)
        items = result.model_dump().get("items") or []
    except Exception:
        items = [
            await extract_wrong_note_parts(
                ocr_text=ocr_text,
                supplied_question=supplied_question,
                supplied_student_answer=supplied_student_answer,
            )
        ]

    normalized = [_normalize_extraction_item(item, ocr_text) for item in items]
    normalized = [item for item in normalized if item.get("question")]
    if not normalized:
        normalized = [
            await extract_wrong_note_parts(
                ocr_text=ocr_text,
                supplied_question=supplied_question,
                supplied_student_answer=supplied_student_answer,
            )
        ]
    return normalized


async def extract_wrong_note_parts(
    ocr_text: str,
    supplied_question: str | None = None,
    supplied_student_answer: str | None = None,
) -> dict:
    if supplied_question and supplied_student_answer:
        return {
            "question": supplied_question,
            "studentWork": supplied_student_answer,
            "studentAnswer": supplied_student_answer,
            "hasStudentWork": True,
            "confidence": 1.0,
        }

    prompt = f"""
Split this OCR text from a CBSE maths upload into the original question and any student's working/answer.

LaTeX formatting rules:
- Preserve and normalize mathematical notation using LaTeX where possible.
- Use \\( ... \\) for inline math and \\[ ... \\] for display math in question, studentWork, and studentAnswer.
- Do not use raw $...$ or $$...$$ delimiters.
- Every expression containing fractions, powers, roots, matrices, cases, inequalities, equations, vectors, functions, limits, summations, or integrals must be inside valid LaTeX delimiters.
- Use valid KaTeX-compatible syntax only: powers as x^{{2}} or x^{{n}}, roots as \\sqrt{{x}}, fractions as \\frac{{a}}{{b}}, multiplication as \\times or \\cdot, and matrices as \\begin{{bmatrix}} ... \\end{{bmatrix}}.
- In matrix/cases/aligned environments, every row separator must be \\\\ and every alignment separator must be &. Do not leave bare table rows outside an environment.
- If the OCR contains both plain text math and LaTeX for the same expression, keep the valid LaTeX version and drop the plain duplicate.
- Before returning JSON, audit question, studentWork, and studentAnswer: no malformed LaTeX, no unmatched \\(, \\), \\[, \\], \\begin{{...}}, or \\end{{...}}, and no raw matrix/table rows such as "a & b \\\\ c & d" outside an environment.
- Keep JSON valid: LaTeX must stay inside normal JSON string values, with no markdown code fences.

Return JSON only:
{{
  "question": "the problem statement visible in the image, or the supplied question if present",
  "studentWork": "all visible student working/answer lines, or null if this is only a question",
  "studentAnswer": "the student's final answer if visible, otherwise null",
  "hasStudentWork": true,
  "confidence": 0.8
}}

Rules:
- If a supplied question is present, use it exactly as the question.
- hasStudentWork must be false when the upload contains only a question/problem statement and no attempted answer.
- Do not copy the question into studentWork. studentWork is only the student's attempted solution, rough work, final answer, teacher-marked solution, or answer lines.
- When OCR text contains multiple labelled files/pages, treat them as one unordered submission. The question and the student's working may appear in any file and may be split across files.
- Separate question text from student working by content, not by upload order. For example, accept solution-question-solution, half-question-with-answer plus continuation, or question appearing after the solution.
- Combine all visible student working from all files into studentWork in the most logical mathematical order. Do not drop continuation work just because it appears before/after question text.
- Do not include artificial labels such as "File 1" or filenames in question, studentWork, or studentAnswer.
- OCR may contain the same math twice, once as plain text and once as LaTeX. Keep only the clearest version; do not duplicate equivalent equations in question, studentWork, or studentAnswer.
- If the upload is only a student's worked answer sheet and the original question is not separately visible, infer the most likely question from the work when possible, keep the full worked answer in studentWork, and set hasStudentWork to true.
- If the original question is not clearly separated and no attempted work is visible, use the full OCR text as question and set studentWork to null.
- If a worked solution or final answer is visible after the question, keep the question separate and put all solution/answer lines in studentWork.
- Preserve mathematical notation as much as possible, using the LaTeX rules above.

Supplied question:
{supplied_question or ''}

Supplied student answer/work:
{supplied_student_answer or ''}

OCR text:
{ocr_text}
"""

    try:
        result = await structured(prompt, WrongNoteExtraction)
        data = result.model_dump()
    except Exception:
        data = {
            "question": supplied_question or ocr_text,
            "studentWork": supplied_student_answer,
            "studentAnswer": supplied_student_answer,
            "hasStudentWork": bool(supplied_student_answer),
            "confidence": 0.3,
        }

    if supplied_question:
        data["question"] = supplied_question
    if supplied_student_answer:
        data["studentWork"] = supplied_student_answer
        data["studentAnswer"] = supplied_student_answer
        data["hasStudentWork"] = True
        return data
    return _normalize_extraction_item(data, ocr_text)


def _normalize_extraction_item(data: dict, ocr_text: str) -> dict:
    for key in ("question", "studentWork", "studentAnswer"):
        if isinstance(data.get(key), str):
            data[key] = _dedupe_repeated_text(data[key])

    student_work = data.get("studentWork")
    is_answer_sheet = _looks_like_student_work(student_work)
    if not student_work or (
        not is_answer_sheet
        and (_same_text(student_work, data.get("question")) or _same_text(student_work, ocr_text))
    ):
        data["studentWork"] = None
        data["studentAnswer"] = None
        data["hasStudentWork"] = False
    else:
        data["hasStudentWork"] = True
    return data


def _dedupe_repeated_text(value: str) -> str:
    lines = []
    seen = set()
    for raw_line in value.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        line = _collapse_exact_repeated_halves(raw_line.strip())
        if not line:
            if lines and lines[-1]:
                lines.append("")
            continue
        compact = _compact(line)
        if compact and compact in seen:
            continue
        seen.add(compact)
        lines.append(line)
    return "\n".join(lines).strip()


def _collapse_exact_repeated_halves(value: str) -> str:
    compact = _compact(value)
    if len(compact) < 8 or len(compact) % 2:
        return value

    half = len(compact) // 2
    if compact[:half] != compact[half:]:
        return value

    for split_at in range(len(value) // 2 - 3, len(value) // 2 + 4):
        if split_at <= 0 or split_at >= len(value):
            continue
        left = value[:split_at].strip()
        right = value[split_at:].strip()
        if _compact(left) == _compact(right):
            return left
    return value


def _same_text(left: str | None, right: str | None) -> bool:
    if not left or not right:
        return False
    return _compact(left) == _compact(right)


def _compact(value: str) -> str:
    return "".join(ch.lower() for ch in value if ch.isalnum())


def _looks_like_student_work(value: str | None) -> bool:
    if not value:
        return False

    lowered = value.lower()
    evidence_words = ("lhs", "rhs", "therefore", "hence", "verified", "answer", "solution")
    return bool(
        value.count("=") >= 2
        or any(symbol in value for symbol in ("\u2234", "\u21d2", "=>"))
        or any(word in lowered for word in evidence_words)
    )
