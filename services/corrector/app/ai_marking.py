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
)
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

Given the question, maximum marks, and the student's work/answer, award marks and extract UNIVERSAL cognitive evidence.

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

Rules:
- Award partial credit when the method is partially correct but incomplete or has calculation errors.
- Distinguish arithmetic slips from conceptual errors.
- Include ALL 9 reasoning dimensions in evidence.dimensions (use value "unknown" and low confidence when not observables from the work — do NOT invent).
- Use universal cognitive dimensions only — never invent topic-specific boolean field names.
- For process fields: only report what is visible in the student work; use null/unknown when unsupported by the text.
- Do NOT invent wall-clock time, hints, calculator usage, or stroke-level erasures.
- Map misconceptions to closed errorCode values when possible.
- If no student attempt is visible, set awardedMarks to 0 and evidence.process.hasStudentWork to false.
- awardedMarks must be between 0 and {max_marks} inclusive.
- totalMarks must equal {max_marks}.

Question ({question_number}, max {max_marks} marks):
{question}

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
        extraction_confidence=item.extractionConfidence if item.extractionConfidence is not None else 0.5,
        evidence_model_version=EVIDENCE_MODEL_VERSION,
        evidence_prompt_version=EVIDENCE_PROMPT_VERSION,
    )
    result = await structured(prompt, AiMarkingResult)
    result.awardedMarks = max(0.0, min(float(result.awardedMarks), item.maxMarks))
    result.totalMarks = item.maxMarks
    return _ensure_evidence(result, item)
