from __future__ import annotations

import json
import os
import re
from typing import Literal

from pydantic import BaseModel, Field

from app.llm import structured_marking
from app.marking_plan import detect_question_type
from app.utils import format_prompt_template
from app.schemas import (
    AiMarkingResult,
    ConceptualWeakness,
    MarkingPlanStep,
    MarkingStepResult,
    MatchedQuestionAnswer,
    QuestionMarkingPlan,
)

_OPTION_LETTER_RE = re.compile(r"\b([A-Da-d])\b")
_MCQ_MARKED_RE = re.compile(
    r"(?:^|\s)(?:option\s*)?([A-Da-d])(?:\s*[\).:]|$)|(?:\(([A-Da-d])\))",
    re.IGNORECASE,
)

MARKING_JUDGE_ENABLED = os.getenv("MARKING_JUDGE_ENABLED", "false").lower() in ("1", "true", "yes")

EVIDENCE_LEDGER_PROMPT = """You are an expert CBSE/NCERT mathematics examiner. Mark the student's work for ONE question.

You have NOT seen this student's work before. Read their actual solution and award marks with an evidence ledger.

Return JSON only matching this schema:
{
  "markingDecisions": [
    {
      "order": 1,
      "label": "what aspect of the work you evaluated (e.g. correct substitution, valid alternative method, sign error)",
      "awardedMarks": 1.0,
      "marksAtStake": 1.5,
      "decisionType": "AWARD|PARTIAL|DEDUCT|NOT_ATTEMPTED",
      "evidenceQuote": "exact quote from student work supporting this decision",
      "reason": "why these marks were awarded, partially awarded, or deducted"
    }
  ],
  "finalAnswerCorrect": true,
  "overallFeedback": "brief summary for the student",
  "strengths": ["what the student did well"],
  "conceptualWeaknesses": [
    {
      "area": "topic",
      "description": "what was misunderstood",
      "severity": "minor|moderate|major",
      "evidence": "quote from student work",
      "remediation": "what to practice"
    }
  ],
  "improvementFocus": "single priority for improvement"
}

Rules:
- Maximum marks for this question: {max_marks}. The sum of markingDecisions[].awardedMarks must be between 0 and {max_marks}.
- Use marks in increments of 0.5 only.
- Accept ANY mathematically valid method — do not penalize a correct alternative approach just because it differs from a standard solution path.
- Each decision MUST cite evidence from the student's work in evidenceQuote. Use "(none)" only when there is truly no attempt for that aspect.
- Include a decision for every meaningful award AND every meaningful deduction (explain why marks were lost).
- marksAtStake = the marks available for that aspect before marking (useful for partial credit display).
- decisionType AWARD = full marks for that aspect; PARTIAL = some marks; DEDUCT = 0 marks with visible wrong work; NOT_ATTEMPTED = no evidence for that aspect.
- Do NOT return a total awardedMarks field — totals are computed from markingDecisions.
- Distinguish arithmetic slips from conceptual errors in conceptualWeaknesses.
- Use empty conceptualWeaknesses when fully correct.

Question ({question_number}, max {max_marks} marks):
{question}

Student work:
{student_work}

Student final answer:
{student_answer}

OCR slice fallback:
{ocr_slice}
"""

JUDGE_LEDGER_PROMPT = """You are a senior CBSE mathematics examiner reviewing an AI marking ledger for fairness.

Check whether:
1. Each award/deduction is supported by the quoted evidence from student work.
2. Alternative valid solution methods were not unfairly penalized.
3. The sum of awardedMarks is fair for the work shown (max {max_marks} marks).

Return JSON only:
{
  "approved": true,
  "markingDecisions": [
    {
      "order": 1,
      "label": "...",
      "awardedMarks": 1.0,
      "marksAtStake": 1.5,
      "decisionType": "AWARD|PARTIAL|DEDUCT|NOT_ATTEMPTED",
      "evidenceQuote": "...",
      "reason": "..."
    }
  ],
  "reviewNotes": "brief note on what you changed, if anything"
}

If approved with no changes, return the same markingDecisions unchanged with approved=true.
If not fair, return approved=false and corrected markingDecisions (sum must be 0 to {max_marks}).

Question ({question_number}, max {max_marks} marks):
{question}

Student work:
{student_work}

Proposed ledger:
{ledger_json}
"""


class MarkingDecision(BaseModel):
    order: int
    label: str
    awardedMarks: float
    marksAtStake: float = 0.0
    decisionType: Literal["AWARD", "PARTIAL", "DEDUCT", "NOT_ATTEMPTED"] = "AWARD"
    evidenceQuote: str = ""
    reason: str = ""


class _LedgerEvaluation(BaseModel):
    markingDecisions: list[MarkingDecision] = Field(default_factory=list)
    finalAnswerCorrect: bool | None = None
    overallFeedback: str = ""
    strengths: list[str] = Field(default_factory=list)
    conceptualWeaknesses: list[ConceptualWeakness] = Field(default_factory=list)
    improvementFocus: str = ""


class _JudgeReview(BaseModel):
    approved: bool = True
    markingDecisions: list[MarkingDecision] = Field(default_factory=list)
    reviewNotes: str = ""


def _extract_option_letter(text: str | None) -> str | None:
    if not text:
        return None
    stripped = text.strip()
    for pattern in (_MCQ_MARKED_RE, _OPTION_LETTER_RE):
        match = pattern.search(stripped)
        if match:
            letter = match.group(1) or match.group(2)
            if letter:
                return letter.upper()
    if len(stripped) == 1 and stripped.upper() in "ABCD":
        return stripped.upper()
    return None


def _round_half(value: float) -> float:
    return round(value * 2) / 2


def _status_for_award(awarded: float, max_marks: float) -> Literal["AWARDED", "PARTIAL", "DEDUCTED", "NOT_ATTEMPTED"]:
    if awarded <= 0:
        return "NOT_ATTEMPTED" if max_marks > 0 else "DEDUCTED"
    if awarded >= max_marks:
        return "AWARDED"
    return "PARTIAL"


def _decision_type_to_status(
    decision_type: str,
    awarded: float,
    at_stake: float,
) -> Literal["AWARDED", "PARTIAL", "DEDUCTED", "NOT_ATTEMPTED"]:
    if decision_type == "NOT_ATTEMPTED":
        return "NOT_ATTEMPTED"
    if decision_type == "DEDUCT":
        return "DEDUCTED"
    if decision_type == "PARTIAL":
        return "PARTIAL"
    if decision_type == "AWARD":
        return "AWARDED" if awarded >= at_stake else "PARTIAL"
    return _status_for_award(awarded, at_stake)


def _decisions_to_step_results(decisions: list[MarkingDecision]) -> list[MarkingStepResult]:
    step_results: list[MarkingStepResult] = []
    for index, decision in enumerate(decisions, start=1):
        order = decision.order or index
        at_stake = decision.marksAtStake if decision.marksAtStake > 0 else max(decision.awardedMarks, 0.5)
        awarded = _round_half(max(0.0, decision.awardedMarks))
        step_results.append(
            MarkingStepResult(
                stepId=f"D{index}",
                order=order,
                criterion=decision.label.strip(),
                maxMarks=_round_half(at_stake),
                awardedMarks=awarded,
                status=_decision_type_to_status(decision.decisionType, awarded, at_stake),
                evidenceQuote=(decision.evidenceQuote or "(none)").strip(),
                reason=(decision.reason or decision.label).strip(),
                isSatisfied=awarded >= at_stake and awarded > 0,
            )
        )
    return step_results


def _clamp_total_awarded(step_results: list[MarkingStepResult], max_marks: float) -> list[MarkingStepResult]:
    total = _round_half(sum(step.awardedMarks for step in step_results))
    if total <= max_marks:
        return step_results

    scale = max_marks / total if total > 0 else 0.0
    scaled: list[MarkingStepResult] = []
    running = 0.0
    for step in step_results:
        raw = _round_half(step.awardedMarks * scale)
        remaining = max(0.0, max_marks - running)
        awarded = _round_half(min(raw, remaining))
        running = _round_half(running + awarded)
        scaled.append(
            step.model_copy(
                update={
                    "awardedMarks": awarded,
                    "status": _status_for_award(awarded, step.maxMarks),
                    "isSatisfied": awarded >= step.maxMarks and awarded > 0,
                }
            )
        )
    return scaled


def _build_rationale(step_results: list[MarkingStepResult]) -> str:
    parts: list[str] = []
    for step in step_results:
        parts.append(
            f"{step.order}. {step.criterion}: {step.awardedMarks}/{step.maxMarks} — {step.reason}",
        )
    return " ".join(parts)


def _student_work_text(item: MatchedQuestionAnswer) -> str:
    student_work = (item.studentWork or "").strip()
    if not student_work and item.ocrSliceText:
        student_work = item.ocrSliceText.strip()
    return student_work


def _minimal_mcq_plan(item: MatchedQuestionAnswer) -> QuestionMarkingPlan:
    return QuestionMarkingPlan(
        questionNumber=item.questionNumber,
        questionType="MCQ",
        maxMarks=item.maxMarks,
        steps=[
            MarkingPlanStep(
                stepId="S1",
                order=1,
                criterion="Correct option selected",
                marks=item.maxMarks,
            )
        ],
    )


def _no_attempt_result(item: MatchedQuestionAnswer) -> AiMarkingResult:
    step_results = [
        MarkingStepResult(
            stepId="D1",
            order=1,
            criterion="Question attempt",
            maxMarks=item.maxMarks,
            awardedMarks=0.0,
            status="NOT_ATTEMPTED",
            evidenceQuote="(none)",
            reason="No attempt detected for this question.",
            isSatisfied=False,
        )
    ]

    return AiMarkingResult(
        awardedMarks=0.0,
        totalMarks=item.maxMarks,
        finalAnswerCorrect=False,
        overallFeedback="No attempt detected for this question.",
        markingRationale="The answer sheet contained no visible work or final answer for this question.",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="Attempt every question, showing your working where required.",
        markingMode="no_attempt",
        stepResults=step_results,
        satisfiedSteps=[],
        missingSteps=["No attempt"],
    )


def _mcq_result(
    item: MatchedQuestionAnswer,
    plan: QuestionMarkingPlan,
    student_option: str | None,
    correct_option: str | None,
) -> AiMarkingResult:
    is_correct = bool(
        student_option
        and correct_option
        and student_option.upper() == correct_option.upper(),
    )
    awarded = plan.maxMarks if is_correct else 0.0
    plan_step = plan.steps[0] if plan.steps else None
    step_results: list[MarkingStepResult] = []

    if plan_step:
        reason = (
            f"Selected option {student_option} matches correct option {correct_option}."
            if is_correct
            else (
                f"Selected option {student_option or '(none)'} does not match correct option {correct_option or '(unknown)'}."
                if student_option
                else "No option letter detected in student answer."
            )
        )
        step_results.append(
            MarkingStepResult(
                stepId=plan_step.stepId,
                order=plan_step.order,
                criterion=plan_step.criterion,
                maxMarks=plan_step.marks,
                awardedMarks=awarded,
                status="AWARDED" if is_correct else "DEDUCTED",
                evidenceQuote=(item.studentAnswer or item.studentWork or "(none)").strip(),
                reason=reason,
                isSatisfied=is_correct,
            )
        )

    rationale = _build_rationale(step_results)
    return AiMarkingResult(
        awardedMarks=awarded,
        totalMarks=item.maxMarks,
        finalAnswerCorrect=is_correct,
        overallFeedback=(
            "Correct option selected."
            if is_correct
            else "Incorrect option or no clear selection."
        ),
        markingRationale=rationale,
        strengths=["Correct MCQ selection."] if is_correct else [],
        conceptualWeaknesses=[],
        improvementFocus="Review the concept tested by this MCQ." if not is_correct else "",
        markingMode="deterministic_mcq",
        stepResults=step_results,
        satisfiedSteps=[plan_step.criterion] if is_correct and plan_step else [],
        missingSteps=[] if is_correct else [plan_step.criterion] if plan_step else [],
    )


async def _resolve_correct_option(plan: QuestionMarkingPlan | None, question: str) -> str | None:
    if plan and plan.correctOption:
        return plan.correctOption.upper()
    if plan and plan.modelSolution:
        letter = _extract_option_letter(plan.modelSolution)
        if letter:
            return letter

    prompt = f"""From this MCQ, identify the correct option letter (A, B, C, or D).

Return JSON: {{"correctOption": "A"}}

Question:
{question}
"""
    try:
        class _OptionResult(BaseModel):
            correctOption: str

        result = await structured_marking(prompt, _OptionResult)
        return _extract_option_letter(result.correctOption)
    except Exception:
        return None


async def _mark_mcq(item: MatchedQuestionAnswer, plan: QuestionMarkingPlan | None) -> AiMarkingResult:
    resolved_plan = plan or _minimal_mcq_plan(item)
    student_option = _extract_option_letter(item.studentAnswer) or _extract_option_letter(item.studentWork)
    correct_option = await _resolve_correct_option(resolved_plan, item.question)
    return _mcq_result(item, resolved_plan, student_option, correct_option)


async def _judge_ledger(
    item: MatchedQuestionAnswer,
    decisions: list[MarkingDecision],
    student_work: str,
) -> list[MarkingDecision]:
    if not MARKING_JUDGE_ENABLED or not decisions:
        return decisions

    prompt = format_prompt_template(
        JUDGE_LEDGER_PROMPT,
        max_marks=item.maxMarks,
        question_number=item.questionNumber,
        question=item.question,
        student_work=student_work or "(none extracted)",
        ledger_json=json.dumps([decision.model_dump() for decision in decisions], indent=2),
    )

    try:
        review = await structured_marking(prompt, _JudgeReview)
        if review.approved or not review.markingDecisions:
            return decisions
        return review.markingDecisions
    except Exception:
        return decisions


async def _mark_by_evidence_ledger(item: MatchedQuestionAnswer) -> AiMarkingResult:
    student_work = _student_work_text(item)

    prompt = format_prompt_template(
        EVIDENCE_LEDGER_PROMPT,
        max_marks=item.maxMarks,
        question_number=item.questionNumber,
        question=item.question,
        student_work=student_work or "(none extracted)",
        student_answer=(item.studentAnswer or "").strip() or "(none extracted)",
        ocr_slice=(item.ocrSliceText or "").strip() or "(none)",
    )

    evaluation = await structured_marking(prompt, _LedgerEvaluation)
    decisions = await _judge_ledger(item, evaluation.markingDecisions, student_work)

    if not decisions:
        decisions = [
            MarkingDecision(
                order=1,
                label="Overall attempt",
                awardedMarks=0.0,
                marksAtStake=item.maxMarks,
                decisionType="NOT_ATTEMPTED",
                evidenceQuote="(none)",
                reason="No marking decisions returned by the model.",
            )
        ]

    step_results = _clamp_total_awarded(_decisions_to_step_results(decisions), item.maxMarks)
    awarded = _round_half(sum(step.awardedMarks for step in step_results))

    rationale = _build_rationale(step_results)
    satisfied = [step.criterion for step in step_results if step.isSatisfied]
    missing = [step.criterion for step in step_results if not step.isSatisfied and step.awardedMarks <= 0]

    return AiMarkingResult(
        awardedMarks=awarded,
        totalMarks=item.maxMarks,
        finalAnswerCorrect=evaluation.finalAnswerCorrect,
        overallFeedback=evaluation.overallFeedback or rationale,
        markingRationale=rationale,
        strengths=evaluation.strengths,
        conceptualWeaknesses=evaluation.conceptualWeaknesses,
        improvementFocus=evaluation.improvementFocus,
        markingMode="evidence_ledger",
        stepResults=step_results,
        satisfiedSteps=satisfied,
        missingSteps=missing,
    )


async def mark_with_ai(
    item: MatchedQuestionAnswer,
    plan: QuestionMarkingPlan | None = None,
) -> AiMarkingResult:
    if item.noAttempt or (
        not (item.studentWork and item.studentWork.strip())
        and not (item.studentAnswer and item.studentAnswer.strip())
        and not (item.ocrSliceText and item.ocrSliceText.strip())
    ):
        return _no_attempt_result(item)

    question_type = detect_question_type(item.question, item.maxMarks)
    if question_type == "MCQ" and item.maxMarks <= 1:
        return await _mark_mcq(item, plan)

    result = await _mark_by_evidence_ledger(item)
    result.awardedMarks = max(0.0, min(result.awardedMarks, item.maxMarks))
    result.totalMarks = item.maxMarks
    return result
