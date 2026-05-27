from pydantic import BaseModel, Field

from llm import structured


class WrongNoteExtraction(BaseModel):
    question: str = Field(min_length=1)
    studentWork: str = Field(min_length=1)
    studentAnswer: str | None = None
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
            "confidence": 1.0,
        }

    prompt = f"""
Split this OCR text from a student's CBSE maths wrong-note image into the original question and the student's working.

Return JSON only:
{{
  "question": "the problem statement visible in the image, or the supplied question if present",
  "studentWork": "all visible student working/answer lines",
  "studentAnswer": "the student's final answer if visible, otherwise null",
  "confidence": 0.8
}}

Rules:
- If a supplied question is present, use it exactly as the question.
- If the original question is not clearly separated, use the full OCR text as question and studentWork.
- Preserve mathematical notation as much as possible.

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
            "studentWork": supplied_student_answer or ocr_text,
            "studentAnswer": supplied_student_answer,
            "confidence": 0.3,
        }

    if supplied_question:
        data["question"] = supplied_question
    if supplied_student_answer:
        data["studentWork"] = supplied_student_answer
        data["studentAnswer"] = supplied_student_answer
    return data
