from __future__ import annotations

from typing import Any, List

from pydantic import BaseModel, Field

from llm import structured


LATEX_OUTPUT_RULES = r"""
LaTeX formatting rules for all student-facing math text:
- Write mathematical expressions, equations, formulas, units attached to quantities, intervals, sets, and final answers in LaTeX.
- Use \( ... \) for inline math and \[ ... \] for displayed multi-line or important equations.
- Do not use raw $...$ or $$...$$ delimiters.
- Keep JSON valid: LaTeX must stay inside normal JSON string values, with no markdown code fences.
- Plain explanatory words may remain normal text; only mathematical notation needs LaTeX delimiters.
""".strip()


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
    hasConceptualError: bool | None = None
    isComplete: bool | None = None
    stepResults: List[StepAward] = Field(default_factory=list)
    satisfiedSteps: List[str] = Field(default_factory=list)
    missingSteps: List[str] = Field(default_factory=list)
    overallFeedback: str
    improvementFocus: str


class MarkingAdjudication(BaseModel):
    shouldOverride: bool
    reason: str
    totalMarks: float
    awardedMarks: float
    finalAnswerCorrect: bool | None = None
    hasConceptualError: bool | None = None
    isComplete: bool | None = None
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

{LATEX_OUTPUT_RULES}

Return JSON only in this exact shape:
{{
  "totalMarks": 2,
  "awardedMarks": 1.5,
  "finalAnswerCorrect": false,
  "hasConceptualError": false,
  "isComplete": false,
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
- Treat the student work as a solved answer, not as a request for a fresh solution.
- Extract the student's final answer from the last answer/conclusion line when full working is supplied. Do not compare the whole working text literally with the final answer.
- Use fuzzy matching for rubric steps: accept equivalent wording, reordered but valid reasoning, equivalent algebraic forms, and valid alternative methods.
- Mark a step satisfied only when the student's work shows enough mathematical evidence for that rubric idea; do not require exact phrasing from the marking scheme.
- Penalize the same arithmetic/copying error only once when later steps follow from it.
- Do not invent marks outside the rubric's total marks.
- If evidence is missing for a step, award 0 for that step and explain what is missing.
- If the final answer is wrong, set finalAnswerCorrect to false.
- If the main concept, formula, theorem, or method is wrong, set hasConceptualError to true even if some arithmetic is present.
- If all rubric steps are satisfied, set isComplete to true and say clearly in overallFeedback that all required steps are present.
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

    raw_data = result.model_dump()
    total = float(scheme.get("totalMarks") or raw_data.get("totalMarks") or 0)
    data = _finalize_marking_data(
        raw_data,
        total=total,
        scheme=scheme,
        marking_context=marking_context,
    )

    if _needs_adjudication(data, total, final_answer_correct, student_work):
        adjudication = await _adjudicate_student_work(
            question=question,
            student_work=student_work,
            correct_answer=correct_answer,
            scheme=scheme,
            rubric=rubric,
            detected=detected,
            solution_draft=solution_draft,
            initial_evaluation=data,
        )
        if adjudication:
            if _should_apply_adjudication(data, adjudication, total):
                data = _finalize_marking_data(
                    adjudication.model_dump(exclude={"shouldOverride", "reason"}),
                    total=total,
                    scheme=scheme,
                    marking_context=marking_context,
                )
                data["adjudication"] = {"overrode": True, "reason": adjudication.reason}
            else:
                data["adjudication"] = {"overrode": False, "reason": adjudication.reason}
    return data


async def _adjudicate_student_work(
    question: str,
    student_work: str,
    correct_answer: str | None,
    scheme: dict[str, Any],
    rubric: dict[str, Any],
    detected: dict[str, Any] | None,
    solution_draft: dict[str, Any] | None,
    initial_evaluation: dict[str, Any],
) -> MarkingAdjudication | None:
    prompt = f"""
You are a senior CBSE maths marking adjudicator. A first-pass examiner may have matched the rubric too literally.

{LATEX_OUTPUT_RULES}

Review the student's actual work against the marking scheme and decide whether the first-pass marking should be kept or overridden.

Return JSON only in this exact shape:
{{
  "shouldOverride": true,
  "reason": "brief reason for keeping or changing the first-pass marking",
  "totalMarks": 2,
  "awardedMarks": 2,
  "finalAnswerCorrect": true,
  "hasConceptualError": false,
  "isComplete": true,
  "stepResults": [
    {{
      "order": 1,
      "criterion": "criterion from rubric",
      "expectedEvidence": "what should appear",
      "studentEvidence": "matching student line or null",
      "marks": 1,
      "awarded": 1,
      "isSatisfied": true,
      "feedback": "brief student-facing feedback"
    }}
  ],
  "satisfiedSteps": ["steps the student has shown adequately"],
  "missingSteps": [],
  "overallFeedback": "2-3 sentence feedback for the student",
  "improvementFocus": "one concrete next correction, or a positive presentation note"
}}

Rules:
- Treat the uploaded/student text as the student's solved answer, not as a request for a new solution.
- Read the whole solution as evidence. Do not require exact wording, exact order, or explicit "Step N" labels.
- A compact line may satisfy multiple rubric items when the mathematics is visibly present.
- For identity/property verification, full method credit is justified when the student correctly evaluates both relevant sides and concludes equality/verification.
- Use the marking scheme marks and total only. Do not invent extra marks.
- If the student work adequately covers the marking scheme, set awardedMarks to totalMarks, isComplete to true, missingSteps to [], and shouldOverride to true when the first pass missed that.
- If work is genuinely missing, incomplete, or mathematically wrong, keep or adjust the lost marks and explain only the missing evidence.
- Set shouldOverride to true only when the first-pass marking is materially wrong or too strict.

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

First-pass evaluation:
{initial_evaluation}

Student work / answer:
{student_work}
"""

    try:
        return await structured(prompt, MarkingAdjudication)
    except Exception:
        return None


def _finalize_marking_data(
    data: dict[str, Any],
    total: float,
    scheme: dict[str, Any],
    marking_context: dict[str, Any] | None,
) -> dict[str, Any]:
    if total > 0:
        data["totalMarks"] = total
        data["awardedMarks"] = max(0, min(total, _float_or_zero(data.get("awardedMarks"))))
    data["schemeId"] = scheme.get("id")
    data["schemeSource"] = (marking_context or {}).get("source")

    step_results = data.get("stepResults", []) or []
    if step_results:
        data["missingSteps"] = [
            step.get("feedback") or step.get("criterion")
            for step in step_results
            if not step.get("isSatisfied")
        ]
        data["satisfiedSteps"] = [
            step.get("criterion")
            for step in step_results
            if step.get("isSatisfied")
        ]
    else:
        data["missingSteps"] = data.get("missingSteps") or []
        data["satisfiedSteps"] = data.get("satisfiedSteps") or []

    data["hasConceptualError"] = bool(data.get("hasConceptualError") or _has_conceptual_error(data))
    data["isComplete"] = bool(
        total > 0
        and _float_or_zero(data.get("awardedMarks")) >= total
        and bool(data.get("stepResults") or data.get("satisfiedSteps"))
        and not data.get("missingSteps")
        and data.get("hasConceptualError") is False
        and data.get("finalAnswerCorrect") is not False
    )
    if data["isComplete"]:
        data["overallFeedback"] = "Well done. All required steps are present for full marks."
        data["improvementFocus"] = "Keep presenting your solution with this level of detail."
    return data


def _needs_adjudication(
    data: dict[str, Any],
    total: float,
    final_answer_correct: bool | None,
    student_work: str,
) -> bool:
    if total <= 0 or data.get("isComplete") is True:
        return False

    final_ok = data.get("finalAnswerCorrect") is True or final_answer_correct is True
    awarded = _float_or_zero(data.get("awardedMarks"))
    has_lost_marks = bool(
        awarded < total
        or data.get("missingSteps")
        or data.get("hasConceptualError") is True
    )
    return bool(has_lost_marks and (final_ok or _has_working_evidence(student_work)))


def _should_apply_adjudication(
    current: dict[str, Any],
    adjudication: MarkingAdjudication,
    total: float,
) -> bool:
    if adjudication.shouldOverride:
        return True

    current_awarded = _float_or_zero(current.get("awardedMarks"))
    adjudicated_awarded = max(0, min(total, _float_or_zero(adjudication.awardedMarks)))
    adjudicated_complete = bool(
        adjudication.isComplete is True
        and adjudicated_awarded >= total
        and adjudication.finalAnswerCorrect is not False
        and adjudication.hasConceptualError is not True
        and not adjudication.missingSteps
    )
    return bool(current.get("isComplete") is not True and adjudicated_complete and adjudicated_awarded >= current_awarded)


def _float_or_zero(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _has_working_evidence(value: str) -> bool:
    lowered = value.lower()
    return bool(
        len(value) >= 40
        and (
            value.count("=") >= 2
            or any(symbol in value for symbol in ("\u2234", "\u21d2", "=>"))
            or any(word in lowered for word in ("lhs", "rhs", "therefore", "hence", "verified"))
        )
    )


def _has_conceptual_error(data: dict[str, Any]) -> bool:
    keywords = ("concept", "formula", "theorem", "method", "identity", "property", "principle")
    for step in data.get("stepResults", []) or []:
        if step.get("isSatisfied"):
            continue
        text = " ".join(str(step.get(key) or "") for key in ("criterion", "feedback", "expectedEvidence"))
        if any(keyword in text.lower() for keyword in keywords):
            return True
    return False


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
        "hasConceptualError": final_answer_correct is False,
        "isComplete": False,
        "stepResults": [],
        "satisfiedSteps": [],
        "missingSteps": [
            "Show the full working so each CBSE marking step can be checked."
        ] if final_answer_correct else ["Submit the full working so each CBSE marking step can be checked."],
        "overallFeedback": feedback,
        "improvementFocus": f"Compare your last line with the verified answer: {correct_answer}.",
    }
