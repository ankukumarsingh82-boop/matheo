from __future__ import annotations

import os

from app.llm import structured
from app.schemas import (
    AiMarkingResult,
    EvidenceCognitive,
    EvidenceConfidences,
    EvidenceDimension,
    EvidenceMisconception,
    EvidencePresentation,
    EvidenceProcess,
    EvidenceProvenance,
    HomeworkEvidenceBlock,
    MatchedQuestionAnswer,
    QuestionSolution,
)
from app.trace import trace_label
from app.utils import format_prompt_template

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

Given the question, maximum marks, the model solution (when provided), and the student's work/answer,
award marks, provide structured feedback, and extract UNIVERSAL cognitive evidence.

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
  "improvementFocus": "<single priority for improvement>",
  "firstErrorStep": <"short quote of the first wrong step in the student's work" or null>,
  "solutionFocus": <{{"stepIds": ["s2"], "note": "<1-2 sentences: what to read carefully and why>"}} or null>,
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
      "strategyUsed": "<short strategy label or unknown>",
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

Using the model solution (when provided below):
- Treat it as the answer key: judge correctness against it instead of re-deriving the answer.
- If the student used a different but valid method that reaches the correct answer, award full marks.
- Set solutionFocus to the model-solution step id(s) that cover the exact concept the student got wrong,
  with a short note telling the student what to read carefully in those steps and why.
- Set solutionFocus to null when the answer is fully correct, no attempt was made,
  or no model solution was provided.

Evidence rules:
- Award partial credit when the method is partially correct but incomplete or has calculation errors.
- Include ALL 9 reasoning dimensions in evidence.dimensions (use value "unknown" and low confidence when not observables from the work — do NOT invent).
- Use universal cognitive dimensions only — never invent topic-specific boolean field names.
- For process fields: only report what is visible in the student work; use null/unknown when unsupported by the text.
- Do NOT invent wall-clock time, hints, calculator usage, or stroke-level erasures.
- Map misconceptions to closed errorCode values when possible.
- If no student attempt is visible, set awardedMarks to 0 and evidence.process.hasStudentWork to false.

Other rules:
- For MCQs, check the selected option against the correct answer.
- For case-study sub-parts, mark only what the student attempted for this specific question.
- If no student attempt is visible, set awardedMarks to 0 and explain no attempt was found.
- awardedMarks must be between 0 and {max_marks} inclusive.
- totalMarks must equal {max_marks}.
- Use empty strengths list when nothing was done correctly.
- Use empty conceptualWeaknesses when the answer is fully correct or no attempt was made.
- Set firstErrorStep to a short quote of the first wrong step, or null when there is no error.

Language rules for every student-facing field (overallFeedback, strengths, conceptualWeaknesses
descriptions and remediation, improvementFocus, solutionFocus.note):
- Very simple English. Short sentences. Everyday words.
- No difficult terms (never write things like "remediation" or "conceptual lacunae" in the text itself).
- Write so a 13-15 year old understands every sentence without help.
- Be kind and encouraging, but honest about mistakes.

Question ({question_number}, max {max_marks} marks):
{question}

Model solution (answer key):
{solution}

Student work:
{student_work}

Student final answer:
{student_answer}

OCR slice fallback (raw per-question OCR if extraction missed content):
{ocr_slice}

Extraction confidence hint (0-1): {extraction_confidence}
"""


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
    """Render the model solution as numbered steps so the marker can cite step ids."""
    if solution is None or not solution.steps:
        return "(none provided — derive the correct answer yourself, and leave solutionFocus null)"
    lines = [f"{step.id}. {step.text}" for step in solution.steps]
    if solution.finalAnswer and solution.finalAnswer.strip():
        lines.append(f"Final answer: {solution.finalAnswer.strip()}")
    if solution.keyIdea and solution.keyIdea.strip():
        lines.append(f"Key idea: {solution.keyIdea.strip()}")
    return "\n".join(lines)


def _no_attempt_result(item: MatchedQuestionAnswer) -> AiMarkingResult:
    return AiMarkingResult(
        awardedMarks=0.0,
        totalMarks=item.maxMarks,
        finalAnswerCorrect=False,
        overallFeedback="We could not find any work for this question.",
        markingRationale="The answer sheet contained no visible work or final answer for this question.",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="Try every question, and show your working.",
        firstErrorStep=None,
        solutionFocus=None,
        evidence=_empty_evidence(has_student_work=False, extraction_confidence=item.extractionConfidence),
    )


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


def _normalize_solution_focus(result: AiMarkingResult, item: MatchedQuestionAnswer) -> AiMarkingResult:
    if item.solution is None or not item.solution.steps:
        result.solutionFocus = None
    elif result.solutionFocus is not None:
        valid_ids = {step.id for step in item.solution.steps}
        result.solutionFocus.stepIds = [
            step_id for step_id in result.solutionFocus.stepIds if step_id in valid_ids
        ]
        if not result.solutionFocus.stepIds and not result.solutionFocus.note.strip():
            result.solutionFocus = None
    return result


async def mark_with_ai(item: MatchedQuestionAnswer) -> AiMarkingResult:
    # noAttempt is a mapper-computed flag, not a gate: as long as any work,
    # answer, or raw OCR slice exists, let the marker see it.
    if (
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
        solution=render_solution_for_prompt(item.solution),
        student_work=student_work or "(none extracted)",
        student_answer=(item.studentAnswer or "").strip() or "(none extracted)",
        ocr_slice=(item.ocrSliceText or "").strip() or "(none)",
        extraction_confidence=item.extractionConfidence if item.extractionConfidence is not None else 0.5,
        evidence_model_version=EVIDENCE_MODEL_VERSION,
        evidence_prompt_version=EVIDENCE_PROMPT_VERSION,
    )
    with trace_label(f"mark_q{item.questionNumber}"):
        result = await structured(prompt, AiMarkingResult)
    result.awardedMarks = max(0.0, min(float(result.awardedMarks), item.maxMarks))
    result.totalMarks = item.maxMarks
    result = _ensure_evidence(result, item)
    return _normalize_solution_focus(result, item)
