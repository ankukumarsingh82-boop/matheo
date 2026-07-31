from __future__ import annotations

import os
from typing import NamedTuple

from app.llm import structured
from app.method_align import (
    align_method,
    render_criteria_for_prompt,
)
from app.schemas import (
    AiMarkingResult,
    EvidenceCognitive,
    EvidenceConfidences,
    EvidenceDimension,
    EvidencePresentation,
    EvidenceProcess,
    EvidenceProvenance,
    HomeworkEvidenceBlock,
    MarkingCriterion,
    MarkingStepResult,
    MatchedQuestionAnswer,
    MethodAlignmentResult,
    QuestionSolution,
)
from app.trace import trace_label
from app.utils import format_prompt_template


class MarkWithPrompt(NamedTuple):
    result: AiMarkingResult
    rendered_prompt: str | None

EVIDENCE_PROMPT_VERSION = os.getenv("CORRECTOR_EVIDENCE_PROMPT_VERSION", "corrector-evidence@1")
EVIDENCE_MODEL_VERSION = os.getenv("CORRECTOR_EVIDENCE_MODEL_VERSION", "universal-cognition@1")

REASONING_DIMENSIONS = [
    "problem_understanding",
    "concept_application",
    "procedure_strategy",
    "logical_reasoning",
    "rule_application",
    "state_transformation",
    "computation_accuracy",
    "representation_quality",
    "solution_quality",
]

AI_MARKING_PROMPT = """You are an expert CBSE/NCERT mathematics examiner marking a student's answer.

A method-alignment step has already classified the student's method and frozen the mark criteria below.
You MUST evaluate ONLY those fixed criteria. Do not invent, rename, re-order, or re-split criteria.

Given the question, the method-aligned reference solution (when provided), the frozen criteria, and the student's work,
award marks, provide structured feedback, and extract UNIVERSAL cognitive evidence.

Return JSON only matching this schema:
{{
  "awardedMarks": <number from 0 to maxMarks — MUST equal the sum of stepResults[].awardedMarks>,
  "totalMarks": <maxMarks>,
  "finalAnswerCorrect": <true|false|null>,
  "overallFeedback": "<brief summary for the student>",
  "markingRationale": "<why this score was awarded — must match the step decisions>",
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
  "improvementFocus": "<single priority for improvement>",
  "stepResults": [
    {{
      "stepId": "<MUST match a frozen criterion stepId e.g. s1>",
      "order": <MUST match the frozen criterion order>,
      "criterion": "<MUST match the frozen criterion label exactly>",
      "maxMarks": <MUST match the frozen criterion maxMarks>,
      "awardedMarks": <number 0 to maxMarks for this step>,
      "status": "AWARDED|PARTIAL|DEDUCTED|NOT_ATTEMPTED",
      "evidenceQuote": "<exact quote from student work, or (none) if no attempt for this criterion>",
      "reason": "<short reason for the award>",
      "isSatisfied": <true if awardedMarks equals maxMarks for this step>
    }}
  ],
  "satisfiedSteps": ["<criterion labels fully awarded>"],
  "missingSteps": ["<criterion labels with zero award>"],
  "evidence": {{
    "process": {{
      "stepCount": <integer or null if unknown>,
      "missingSteps": ["<missing rubric/process steps visible from work>"],
      "stepSequenceCorrect": <true|false|null>,
      "isComplete": <true|false|null>,
      "hasStudentWork": <true|false>
    }},
    "dimensions": [
      {{
        "dimension": "<one of: problem_understanding, concept_application, procedure_strategy, logical_reasoning, rule_application, state_transformation, computation_accuracy, representation_quality, solution_quality>",
        "value": "correct|partial|incorrect|high|medium|low|unknown",
        "confidence": <0 to 1>,
        "evidence": "<short quote from student work or null>",
        "score": <0 to 1 or null>
      }}
    ],
    "misconceptions": [
      {{
        "errorCode": "<SIGN|ALG|CON|FORMULA|GRAPH|UNIT|CALC|LOGIC|NOTATION|INCOMPLETE_REASONING|MISINTERPRETATION|MISSING_THEOREM|DIAGRAM_READ|OTHER|null>",
        "area": "<short label>",
        "description": "<what went wrong>",
        "severity": "minor|moderate|major",
        "evidence": "<quote>"
      }}
    ],
    "cognitive": {{
      "bloomLevel": "REMEMBER|UNDERSTAND|APPLY|ANALYZE|EVALUATE|CREATE|unknown",
      "conceptualUnderstanding": "high|medium|low|unknown",
      "proceduralUnderstanding": "high|medium|low|unknown",
      "strategyUsed": "{strategy_used}",
      "errorRecovery": "none|attempted|successful|unknown"
    }},
    "presentation": {{
      "neatnessScore": <0 to 1 or null>,
      "notationCorrect": <true|false|null>,
      "stepSeparation": "clear|partial|poor|unknown",
      "overallPresentationScore": <0 to 1 or null>,
      "confidence": <0 to 1>
    }},
    "confidences": {{
      "ocr": <0 to 1>,
      "llm": <0 to 1>,
      "overall": <0 to 1>
    }},
    "provenance": {{
      "extractedBy": "corrector",
      "extractionModelVersion": "{evidence_model_version}",
      "promptVersion": "{evidence_prompt_version}"
    }}
  }}
}}

Fixed criteria (evaluate ONLY these — do not invent new ones):
{fixed_criteria}

Evidence-ledger marking (required for consistent marks):
- Return exactly one stepResults entry per frozen criterion above, using the same stepId, order, criterion, and maxMarks.
- For each criterion decide AWARDED / PARTIAL / DEDUCTED / NOT_ATTEMPTED and set awardedMarks accordingly.
- Every non-zero award MUST include an evidenceQuote copied from the student's work. Use "(none)" only when there is no attempt for that criterion.
- awardedMarks for the question MUST equal the sum of stepResults[].awardedMarks (within 0.01). Do not invent a different score in prose.
- markingRationale and overallFeedback must stay consistent with the step decisions.
- Do NOT invent criteria from any official preferred method the student did not use.

Method context:
- Detected method: {method_label} ({method_id})
- Method can reach correct answer: {can_reach}
- Validity note: {validity_reason}

Does this work belong to this question? (check this first)
- Answer pages are sometimes missed during scanning, so the work shown below occasionally belongs to a
  different question.
- Before marking, check that the work actually attempts THIS question: same quantities, same given
  values, same topic, and no other question number written on it.
- If the work solves a different problem, award 0 marks, set every step to NOT_ATTEMPTED, and say in
  markingRationale and overallFeedback that no work for this question was found on the uploaded pages.
- Do not award partial credit for correct mathematics that answers a different question.
- Working that is simply incomplete, messy, or wrong still belongs to this question — mark it normally.

Marking rules — error propagation (very important):
- Find each wrong step in the student's work (e.g. differentiating sin x as -cos x).
- Trace which later steps DEPEND on that wrong result. Every dependent step earns ZERO marks —
  no credit for correct-looking algebra built on a wrong value, even if it is internally consistent.
- Later steps that do NOT depend on the error (a separate part, an independent branch,
  a fresh sub-calculation) are marked normally and earn full credit when correct.
- Steps before the first error are marked normally.
- Do NOT award partial credit for a final answer that is only "consistent with" an earlier mistake.

Conceptual review (always do this, even for error-tainted steps):
- Read the ENTIRE student work, including steps that earn zero marks.
- A correct method applied to a wrong intermediate value shows understanding: mention it in strengths
  (but it still earns no marks if it depends on the error).
- Any genuine misunderstanding of a concept, rule, or method anywhere in the work goes in
  conceptualWeaknesses. Finding these is the priority of this review.
- Distinguish arithmetic slips from conceptual errors; only report conceptual weaknesses for
  misunderstandings of concepts, methods, or reasoning.

Using the method-aligned reference solution (when provided below):
- Treat it as the answer key for THIS student's method: judge correctness against it.
- If the alignment marked the method as unable to reach the correct answer, give only limited method credit
  as reflected in the thin frozen criteria — do not invent a full rival-method rubric.

Evidence rules:
- Award partial credit when the method is partially correct but incomplete or has calculation errors.
- Include ALL 9 reasoning dimensions in evidence.dimensions (use value "unknown" and low confidence when not observables from the work — do NOT invent).
- Use universal cognitive dimensions only — never invent topic-specific boolean field names.
- For process fields: only report what is visible in the student work; use null/unknown when unsupported by the text.
- Do NOT invent wall-clock time, hints, calculator usage, or stroke-level erasures.
- Map misconceptions to closed errorCode values when possible.
- If no student attempt is visible, set awardedMarks to 0 and evidence.process.hasStudentWork to false.
- Set evidence.cognitive.strategyUsed to exactly: {strategy_used}

{internal_choice_rules}Other rules:
- For MCQs, check the selected option against the correct answer.
- For case-study sub-parts, mark only what the student attempted for this specific question.
- If no student attempt is visible, set awardedMarks to 0 and explain no attempt was found.
- awardedMarks must be between 0 and {max_marks} inclusive.
- totalMarks must equal {max_marks}.
- Use empty strengths list when nothing was done correctly.
- Use empty conceptualWeaknesses when the answer is fully correct or no attempt was made.

Language rules for every student-facing field (overallFeedback, strengths, conceptualWeaknesses
descriptions and remediation, improvementFocus):
- Very simple English. Short sentences. Everyday words.
- No difficult terms (never write things like "remediation" or "conceptual lacunae" in the text itself).
- Write so a 13-15 year old understands every sentence without help.
- Be kind and encouraging, but honest about mistakes.

Question ({question_number}, max {max_marks} marks):
{question}

Method-aligned reference solution (for this student's method):
{aligned_solution}

Student work:
{student_work}

Student final answer:
{student_answer}

OCR slice fallback (raw per-question OCR if extraction missed content):
{ocr_slice}

Extraction confidence hint (0-1): {extraction_confidence}
"""


def render_internal_choice_rules(item: MatchedQuestionAnswer) -> str:
    """Best-of-attempted-branch rules injected when the question has an internal choice."""
    if not (item.hasInternalChoice or item.orBranches):
        return ""
    labels = [branch.label for branch in (item.orBranches or [])]
    label_a = labels[0] if len(labels) == 2 else "A"
    label_b = labels[1] if len(labels) == 2 else "B"
    return (
        'Internal choice ("OR") rules — this question offers two alternatives:\n'
        f"- The student may answer EITHER alternative ({label_a}) OR ({label_b}). "
        f"Grade whichever alternative the student attempted, out of the full {item.maxMarks} marks.\n"
        "- If the student attempted BOTH alternatives, grade each independently and set awardedMarks "
        "to the HIGHER of the two. Never add the two scores. State in overallFeedback which "
        "alternative was counted.\n"
        "- Judge the attempt against the matching alternative only — do not penalize the student "
        "for not attempting the other alternative.\n\n"
    )


def _empty_evidence(*, has_student_work: bool, extraction_confidence: float | None) -> HomeworkEvidenceBlock:
    dims = [
        EvidenceDimension(dimension=d, value="unknown", confidence=0.2)
        for d in REASONING_DIMENSIONS
    ]
    ocr = float(extraction_confidence) if extraction_confidence is not None else 0.3
    return HomeworkEvidenceBlock(
        process=EvidenceProcess(
            stepCount=0 if not has_student_work else None,
            missingSteps=[],
            stepSequenceCorrect=None,
            isComplete=False if not has_student_work else None,
            hasStudentWork=has_student_work,
        ),
        dimensions=dims,
        misconceptions=[],
        cognitive=EvidenceCognitive(
            bloomLevel="unknown",
            conceptualUnderstanding="unknown",
            proceduralUnderstanding="unknown",
            strategyUsed="unknown",
            errorRecovery="unknown",
        ),
        presentation=EvidencePresentation(confidence=0.2),
        confidences=EvidenceConfidences(ocr=ocr, llm=0.4, overall=min(ocr, 0.4)),
        provenance=EvidenceProvenance(
            extractedBy="corrector",
            extractionModelVersion=EVIDENCE_MODEL_VERSION,
            promptVersion=EVIDENCE_PROMPT_VERSION,
        ),
    )


def render_solution_for_prompt(solution: QuestionSolution | None) -> str:
    """Render a solution as numbered steps for the marking prompt."""
    if solution is None or not solution.steps:
        return "(none provided — thin / invalid-method rubric; judge only against the frozen criteria)"
    lines = [f"{step.id}. {step.text}" for step in solution.steps]
    if solution.finalAnswer and solution.finalAnswer.strip():
        lines.append(f"Final answer: {solution.finalAnswer.strip()}")
    if solution.keyIdea and solution.keyIdea.strip():
        lines.append(f"Key idea: {solution.keyIdea.strip()}")
    return "\n".join(lines)


def _no_attempt_result(item: MatchedQuestionAnswer) -> AiMarkingResult:
    step = MarkingStepResult(
        stepId="s1",
        order=1,
        criterion="Question attempt",
        maxMarks=float(item.maxMarks),
        awardedMarks=0.0,
        status="NOT_ATTEMPTED",
        evidenceQuote="(none)",
        reason="No visible work or final answer for this question.",
        isSatisfied=False,
    )
    return AiMarkingResult(
        awardedMarks=0.0,
        totalMarks=item.maxMarks,
        finalAnswerCorrect=False,
        overallFeedback="We could not find any work for this question.",
        markingRationale="The answer sheet contained no visible work or final answer for this question.",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="Try every question, and show your working.",
        evidence=_empty_evidence(has_student_work=False, extraction_confidence=item.extractionConfidence),
        stepResults=[step],
        satisfiedSteps=[],
        missingSteps=[step.criterion],
    )


def _clamp_step_results(result: AiMarkingResult, max_marks: float) -> AiMarkingResult:
    """Make step awards consistent and set awardedMarks from the ledger sum."""
    if not result.stepResults:
        result.awardedMarks = max(0.0, min(float(result.awardedMarks), max_marks))
        result.totalMarks = max_marks
        return result

    clamped: list[MarkingStepResult] = []
    for index, step in enumerate(result.stepResults, start=1):
        step_max = max(0.0, float(step.maxMarks))
        step_awarded = max(0.0, min(float(step.awardedMarks), step_max))
        status = step.status
        if step_awarded <= 0 and status not in {"NOT_ATTEMPTED", "DEDUCTED"}:
            status = "NOT_ATTEMPTED" if (step.evidenceQuote or "").strip() in {"", "(none)"} else "DEDUCTED"
        elif step_awarded >= step_max - 1e-9 and step_max > 0:
            status = "AWARDED"
            step_awarded = step_max
        elif step_awarded > 0:
            status = "PARTIAL"
        clamped.append(
            MarkingStepResult(
                stepId=step.stepId or f"s{index}",
                order=step.order or index,
                criterion=step.criterion,
                maxMarks=step_max,
                awardedMarks=step_awarded,
                status=status,
                evidenceQuote=(step.evidenceQuote or "(none)").strip() or "(none)",
                reason=step.reason or "",
                isSatisfied=step_awarded >= step_max - 1e-9 and step_max > 0,
            )
        )

    step_max_sum = sum(step.maxMarks for step in clamped)
    if step_max_sum > 0 and abs(step_max_sum - max_marks) > 0.01:
        scale = max_marks / step_max_sum
        scaled: list[MarkingStepResult] = []
        for step in clamped:
            new_max = round(step.maxMarks * scale, 2)
            new_awarded = round(min(step.awardedMarks * scale, new_max), 2)
            scaled.append(
                MarkingStepResult(
                    stepId=step.stepId,
                    order=step.order,
                    criterion=step.criterion,
                    maxMarks=new_max,
                    awardedMarks=new_awarded,
                    status=step.status,
                    evidenceQuote=step.evidenceQuote,
                    reason=step.reason,
                    isSatisfied=new_awarded >= new_max - 1e-9 and new_max > 0,
                )
            )
        clamped = scaled

    awarded = round(sum(step.awardedMarks for step in clamped), 2)
    awarded = max(0.0, min(awarded, max_marks))
    # Fix tiny float drift on the last step if needed.
    drift = round(awarded - sum(step.awardedMarks for step in clamped), 2)
    if clamped and abs(drift) >= 0.01:
        last = clamped[-1]
        adjusted = max(0.0, min(last.awardedMarks + drift, last.maxMarks))
        clamped[-1] = MarkingStepResult(
            stepId=last.stepId,
            order=last.order,
            criterion=last.criterion,
            maxMarks=last.maxMarks,
            awardedMarks=adjusted,
            status=last.status,
            evidenceQuote=last.evidenceQuote,
            reason=last.reason,
            isSatisfied=adjusted >= last.maxMarks - 1e-9 and last.maxMarks > 0,
        )
        awarded = round(sum(step.awardedMarks for step in clamped), 2)
        awarded = max(0.0, min(awarded, max_marks))

    result.stepResults = clamped
    result.awardedMarks = awarded
    result.totalMarks = max_marks
    result.satisfiedSteps = [step.criterion for step in clamped if step.isSatisfied]
    result.missingSteps = [
        step.criterion for step in clamped if not step.isSatisfied and step.awardedMarks <= 0
    ]
    return result


def _apply_fixed_plan(
    result: AiMarkingResult,
    plan: list[MarkingCriterion],
    max_marks: float,
) -> AiMarkingResult:
    """Re-assert Phase-1 criterion ids/labels/maxMarks; map awards by stepId then order."""
    if not plan:
        return _clamp_step_results(result, max_marks)

    by_id = {
        (step.stepId or "").strip(): step
        for step in result.stepResults
        if (step.stepId or "").strip()
    }
    unused = [
        step
        for step in result.stepResults
        if (step.stepId or "").strip() not in {c.stepId for c in plan}
    ]
    unused_by_order = {step.order: step for step in unused}

    mapped: list[MarkingStepResult] = []
    for criterion in plan:
        source = by_id.get(criterion.stepId)
        if source is None:
            source = unused_by_order.pop(criterion.order, None)
        if source is None and unused:
            source = unused.pop(0)
        awarded = float(source.awardedMarks) if source is not None else 0.0
        evidence = (source.evidenceQuote if source is not None else "(none)") or "(none)"
        reason = (source.reason if source is not None else "No matching award for this criterion.") or ""
        status = source.status if source is not None else "NOT_ATTEMPTED"
        mapped.append(
            MarkingStepResult(
                stepId=criterion.stepId,
                order=criterion.order,
                criterion=criterion.criterion,
                maxMarks=float(criterion.maxMarks),
                awardedMarks=awarded,
                status=status,
                evidenceQuote=evidence,
                reason=reason,
                isSatisfied=False,
            )
        )

    result.stepResults = mapped
    return _clamp_step_results(result, max_marks)


def _ensure_evidence(result: AiMarkingResult, item: MatchedQuestionAnswer) -> AiMarkingResult:
    if result.evidence is None:
        result.evidence = _empty_evidence(
            has_student_work=bool(
                (item.studentWork and item.studentWork.strip())
                or (item.studentAnswer and item.studentAnswer.strip())
            ),
            extraction_confidence=item.extractionConfidence,
        )
    # Ensure all reasoning dimensions present
    present = {d.dimension for d in result.evidence.dimensions}
    for dim in REASONING_DIMENSIONS:
        if dim not in present:
            result.evidence.dimensions.append(
                EvidenceDimension(dimension=dim, value="unknown", confidence=0.2)
            )
    if result.evidence.provenance is None:
        result.evidence.provenance = EvidenceProvenance()
    result.evidence.provenance.extractedBy = result.evidence.provenance.extractedBy or "corrector"
    result.evidence.provenance.extractionModelVersion = (
        result.evidence.provenance.extractionModelVersion or EVIDENCE_MODEL_VERSION
    )
    result.evidence.provenance.promptVersion = (
        result.evidence.provenance.promptVersion or EVIDENCE_PROMPT_VERSION
    )
    # Stamp OCR confidence from extraction when missing
    if result.evidence.confidences.ocr is None and item.extractionConfidence is not None:
        result.evidence.confidences.ocr = float(item.extractionConfidence)
    return result


def _stamp_strategy(result: AiMarkingResult, alignment: MethodAlignmentResult) -> AiMarkingResult:
    if result.evidence is None:
        result.evidence = _empty_evidence(has_student_work=True, extraction_confidence=None)
    if result.evidence.cognitive is None:
        result.evidence.cognitive = EvidenceCognitive()
    result.evidence.cognitive.strategyUsed = alignment.methodLabel or alignment.methodId or "unknown"
    return result


async def mark_with_ai(item: MatchedQuestionAnswer) -> MarkWithPrompt:
    # noAttempt is a mapper-computed flag, not a gate: as long as any work,
    # answer, or raw OCR slice exists, let the marker see it.
    if (
        not (item.studentWork and item.studentWork.strip())
        and not (item.studentAnswer and item.studentAnswer.strip())
        and not (item.ocrSliceText and item.ocrSliceText.strip())
    ):
        return MarkWithPrompt(result=_no_attempt_result(item), rendered_prompt=None)

    student_work = (item.studentWork or "").strip()
    if not student_work and item.ocrSliceText:
        student_work = item.ocrSliceText.strip()
    student_answer = (item.studentAnswer or "").strip() or "(none extracted)"

    aligned = await align_method(
        question_number=item.questionNumber,
        question=item.question,
        max_marks=float(item.maxMarks),
        student_work=student_work or "(none extracted)",
        student_answer=student_answer,
        official_solution=item.solution,
    )
    alignment = aligned.result

    mark_prompt = format_prompt_template(
        AI_MARKING_PROMPT,
        max_marks=item.maxMarks,
        question_number=item.questionNumber,
        question=item.question,
        internal_choice_rules=render_internal_choice_rules(item),
        aligned_solution=render_solution_for_prompt(
            alignment.alignedSolution if alignment.canReachCorrectAnswer else None
        ),
        fixed_criteria=render_criteria_for_prompt(alignment.criteria),
        method_id=alignment.methodId,
        method_label=alignment.methodLabel,
        can_reach="yes" if alignment.canReachCorrectAnswer else "no",
        validity_reason=alignment.validityReason or "(none)",
        strategy_used=alignment.methodLabel or alignment.methodId or "unknown",
        student_work=student_work or "(none extracted)",
        student_answer=student_answer,
        ocr_slice=(item.ocrSliceText or "").strip() or "(none)",
        extraction_confidence=item.extractionConfidence if item.extractionConfidence is not None else 0.5,
        evidence_model_version=EVIDENCE_MODEL_VERSION,
        evidence_prompt_version=EVIDENCE_PROMPT_VERSION,
    )
    with trace_label(f"mark_q{item.questionNumber}"):
        reference_images = [
            {
                "mimeType": image.mimeType,
                "dataBase64": image.dataBase64,
                **({"label": image.label} if image.label else {}),
            }
            for image in (item.referenceImages or [])
            if image.dataBase64
        ]
        result = await structured(
            mark_prompt,
            AiMarkingResult,
            images=reference_images or None,
        )
    result = _apply_fixed_plan(result, alignment.criteria, float(item.maxMarks))
    result = _ensure_evidence(result, item)
    result = _stamp_strategy(result, alignment)

    combined_prompt = (
        "=== METHOD ALIGNMENT PROMPT ===\n"
        f"{aligned.rendered_prompt}\n\n"
        "=== MARKING PROMPT ===\n"
        f"{mark_prompt}"
    )
    return MarkWithPrompt(result=result, rendered_prompt=combined_prompt)
