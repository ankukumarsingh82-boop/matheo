from pydantic import BaseModel, Field

from llm import structured


class WrongNoteExtraction(BaseModel):
    question: str = Field(min_length=1)
    studentWork: str | None = None
    studentAnswer: str | None = None
    hasStudentWork: bool = False
    confidence: float = 0.5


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
    else:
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
