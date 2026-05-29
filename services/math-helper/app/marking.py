from typing import Any, List

from pydantic import BaseModel, Field

from llm import structured


class StepAward(BaseModel):
    order: int
    criterion: str
    expectedEvidence: str | None = None
    studentEvidence: str | None = None
    marks: float
    awarded: float
    isSatisfied: bool
    feedback: str


class MarkingEvaluation(BaseModel):
    totalMarks: float
    awardedMarks: float
    finalAnswerCorrect: bool | None = None
    stepResults: List[StepAward] = Field(default_factory=list)
    satisfiedSteps: List[str] = Field(default_factory=list)
    missingSteps: List[str] = Field(default_factory=list)
    overallFeedback: str
    improvementFocus: str


async def evaluate_student_work(
    question: str,
    student_work: str | None,
    correct_answer: str | None,
    marking_context: dict[str, Any] | None,
    detected: dict[str, Any] | None = None,
    solution_draft: dict[str, Any] | None = None,
    final_answer_correct: bool | None = None,
) -> dict[str, Any] | None:
    if not student_work:
        return None

    scheme = (marking_context or {}).get("selected")
    if not scheme:
        return _fallback_final_answer_marking(final_answer_correct, correct_answer)

    rubric = scheme.get("rubric", {}) or {}
    prompt = f"""
You are a CBSE maths examiner. Mark the student's work step-by-step using the given marking scheme.

Return JSON only in this exact shape:
{{
  "totalMarks": 2,
  "awardedMarks": 1.5,
  "finalAnswerCorrect": false,
  "stepResults": [
    {{
      "order": 1,
      "criterion": "criterion from rubric",
      "expectedEvidence": "what should appear",
      "studentEvidence": "matching student line or null",
      "marks": 0.5,
      "awarded": 0.5,
      "isSatisfied": true,
      "feedback": "brief student-facing feedback"
    }}
  ],
  "satisfiedSteps": ["steps the student has shown adequately"],
  "missingSteps": ["steps/evidence the student should add"],
  "overallFeedback": "2-3 sentence feedback for the student",
  "improvementFocus": "one concrete next correction"
}}

Rules:
- Award proportional step marks from the rubric, even if the final answer is wrong.
- Accept equivalent algebraic forms and valid alternative methods.
- Penalize the same arithmetic/copying error only once when later steps follow from it.
- Do not invent marks outside the rubric's total marks.
- If evidence is missing for a step, award 0 for that step and explain what is missing.
- If all rubric steps are satisfied, say clearly in overallFeedback that all required steps are present.
- If steps are missing or too implicit, list exactly what to add in missingSteps and improvementFocus.
- If the final answer is correct but required working is missing, award final-answer credit but still mark the missing reasoning steps.

Detected topic/concepts:
{detected or {}}

Question:
{question}

Correct answer:
{correct_answer}

Reference solution draft:
{solution_draft or {}}

Marking scheme:
{scheme}

Rubric:
{rubric}

Student work / answer:
{student_work}
"""

    try:
        result = await structured(prompt, MarkingEvaluation)
    except Exception:
        return _fallback_final_answer_marking(final_answer_correct, correct_answer, scheme)

    data = result.model_dump()
    total = float(scheme.get("totalMarks") or data.get("totalMarks") or 0)
    if total > 0:
        data["totalMarks"] = total
        data["awardedMarks"] = max(0, min(total, float(data.get("awardedMarks") or 0)))
    data["schemeId"] = scheme.get("id")
    data["schemeSource"] = (marking_context or {}).get("source")
    data["missingSteps"] = [
        step.get("feedback") or step.get("criterion")
        for step in data.get("stepResults", [])
        if not step.get("isSatisfied")
    ]
    data["satisfiedSteps"] = [
        step.get("criterion")
        for step in data.get("stepResults", [])
        if step.get("isSatisfied")
    ]
    return data


def _fallback_final_answer_marking(
    final_answer_correct: bool | None,
    correct_answer: str | None,
    scheme: dict[str, Any] | None = None,
) -> dict[str, Any]:
    total = float((scheme or {}).get("totalMarks") or 1)
    awarded = total if final_answer_correct else 0
    feedback = (
        "The final answer matches. I could not inspect intermediate steps from the submitted text."
        if final_answer_correct
        else "The final answer does not match. Submit the full working to receive step-wise CBSE marks."
    )
    return {
        "schemeId": (scheme or {}).get("id"),
        "schemeSource": "fallback-final-answer",
        "totalMarks": total,
        "awardedMarks": awarded,
        "finalAnswerCorrect": final_answer_correct,
        "stepResults": [],
        "satisfiedSteps": [],
        "missingSteps": [] if final_answer_correct else ["Submit the full working so each CBSE marking step can be checked."],
        "overallFeedback": feedback,
        "improvementFocus": f"Compare your last line with the verified answer: {correct_answer}.",
    }
