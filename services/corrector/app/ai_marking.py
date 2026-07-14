from __future__ import annotations

from app.llm import structured
from app.schemas import AiMarkingResult, MatchedQuestionAnswer
from app.utils import format_prompt_template


AI_MARKING_PROMPT = """You are an expert CBSE/NCERT mathematics examiner marking a student's answer.

Given the question, maximum marks, and the student's work/answer, award marks and provide structured feedback.

Return JSON only matching this schema:
{{
  "awardedMarks": <number from 0 to maxMarks>,
  "totalMarks": <maxMarks>,
  "finalAnswerCorrect": <true|false|null>,
  "overallFeedback": "<brief summary for the student>",
  "markingRationale": "<why this score was awarded>",
  "strengths": ["<what the student did well>"],
  "conceptualWeaknesses": [
    {{
      "area": "<topic or concept area>",
      "description": "<what the student misunderstood>",
      "severity": "minor|moderate|major",
      "evidence": "<quote or paraphrase from student work>",
      "remediation": "<what to study or practice>"
    }}
  ],
  "improvementFocus": "<single priority for improvement>"
}}

Rules:
- Award partial credit when the method is partially correct but incomplete or has calculation errors.
- Distinguish arithmetic slips from conceptual errors; only report conceptual weaknesses for misunderstandings of concepts, methods, or reasoning.
- For MCQs, check the selected option against the correct answer derived from the question.
- For case-study sub-parts, mark only what the student attempted for this specific question.
- If no student attempt is visible, set awardedMarks to 0 and explain no attempt was found.
- awardedMarks must be between 0 and {max_marks} inclusive.
- totalMarks must equal {max_marks}.
- Use empty strengths list when nothing was done correctly.
- Use empty conceptualWeaknesses when the answer is fully correct or no attempt was made.

Question ({question_number}, max {max_marks} marks):
{question}

Student work:
{student_work}

Student final answer:
{student_answer}

OCR slice fallback (raw per-question OCR if extraction missed content):
{ocr_slice}
"""


def _no_attempt_result(item: MatchedQuestionAnswer) -> AiMarkingResult:
    return AiMarkingResult(
        awardedMarks=0.0,
        totalMarks=item.maxMarks,
        finalAnswerCorrect=False,
        overallFeedback="No attempt detected for this question.",
        markingRationale="The answer sheet contained no visible work or final answer for this question.",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="Attempt every question, showing your working where required.",
    )


async def mark_with_ai(item: MatchedQuestionAnswer) -> AiMarkingResult:
    if item.noAttempt or (
        not (item.studentWork and item.studentWork.strip())
        and not (item.studentAnswer and item.studentAnswer.strip())
        and not (item.ocrSliceText and item.ocrSliceText.strip())
    ):
        return _no_attempt_result(item)

    student_work = (item.studentWork or "").strip()
    if not student_work and item.ocrSliceText:
        student_work = item.ocrSliceText.strip()

    prompt = format_prompt_template(
        AI_MARKING_PROMPT,
        max_marks=item.maxMarks,
        question_number=item.questionNumber,
        question=item.question,
        student_work=student_work or "(none extracted)",
        student_answer=(item.studentAnswer or "").strip() or "(none extracted)",
        ocr_slice=(item.ocrSliceText or "").strip() or "(none)",
    )
    result = await structured(prompt, AiMarkingResult)
    result.awardedMarks = max(0.0, min(float(result.awardedMarks), item.maxMarks))
    result.totalMarks = item.maxMarks
    return result
