import { ErrorCode } from '@prisma/client';
import {
  EVIDENCE_MODEL_VERSION,
  EVIDENCE_PROMPT_VERSION,
  EVIDENCE_SCHEMA_VERSION,
  MISCONCEPTION_TO_ERROR_CODE,
  REASONING_DIMENSIONS,
  VALID_ERROR_CODES,
  type EvidenceFamily,
} from '../../common/constants/evidence-dimensions.constants';
import { MEMORY_SCHEMA_VERSIONS } from '../../common/constants/memory-schema.constants';

export type EvidenceDimensionInput = {
  family: EvidenceFamily | string;
  dimension: string;
  value: string;
  score?: number | null;
  confidence?: number | null;
  evidenceRefs?: string[];
  rawNote?: string | null;
};

export type CorrectorEvidenceBlock = {
  process?: {
    stepCount?: number | null;
    missingSteps?: string[];
    stepSequenceCorrect?: boolean | null;
    isComplete?: boolean | null;
    hasStudentWork?: boolean | null;
  };
  dimensions?: Array<{
    dimension: string;
    value: string;
    confidence?: number | null;
    evidence?: string | null;
    score?: number | null;
  }>;
  misconceptions?: Array<{
    errorCode?: string | null;
    area?: string | null;
    description?: string | null;
    severity?: 'minor' | 'moderate' | 'major' | string | null;
    evidence?: string | null;
  }>;
  cognitive?: {
    bloomLevel?: string | null;
    conceptualUnderstanding?: string | null;
    proceduralUnderstanding?: string | null;
    strategyUsed?: string | null;
    errorRecovery?: string | null;
  };
  presentation?: {
    neatnessScore?: number | null;
    notationCorrect?: boolean | null;
    stepSeparation?: string | null;
    overallPresentationScore?: number | null;
    confidence?: number | null;
  };
  confidences?: {
    ocr?: number | null;
    llm?: number | null;
    overall?: number | null;
  };
  provenance?: {
    extractedBy?: string | null;
    extractionModelVersion?: string | null;
    promptVersion?: string | null;
  };
};

export type HomeworkMarkingWithEvidence = {
  awardedMarks: number;
  totalMarks: number;
  finalAnswerCorrect?: boolean | null;
  overallFeedback?: string | null;
  markingRationale?: string | null;
  strengths?: string[] | null;
  conceptualWeaknesses?: Array<{
    area?: string;
    description?: string;
    severity?: string;
    evidence?: string;
    remediation?: string;
  }> | null;
  improvementFocus?: string | null;
  evidence?: CorrectorEvidenceBlock | null;
};

export type BehavioralContext = {
  submittedBeforeDeadline: boolean | null;
  submissionDelayHours: number | null;
  resubmitCount: number;
  returnedThenResubmitted: boolean;
  improvementVsPrior: string | null;
  errorRepeated: boolean;
  similarErrorAsPrior: boolean;
  needsRemediation: boolean;
};

function clamp01(n: number | null | undefined, fallback = 0.5): number {
  if (typeof n !== 'number' || Number.isNaN(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function boolValue(v: boolean | null | undefined): string {
  if (v === true) return 'true';
  if (v === false) return 'false';
  return 'unknown';
}

export function resolveErrorCodeFromMisconception(input: {
  errorCode?: string | null;
  area?: string | null;
  severity?: string | null;
}): ErrorCode {
  const raw = (input.errorCode ?? '').trim().toUpperCase();
  if (raw && VALID_ERROR_CODES.has(raw)) return raw as ErrorCode;

  const area = (input.area ?? '').toLowerCase();
  for (const [needle, code] of Object.entries(MISCONCEPTION_TO_ERROR_CODE)) {
    if (area.includes(needle)) return code as ErrorCode;
  }

  if (input.severity === 'major') return ErrorCode.CON;
  if (input.severity === 'moderate') return ErrorCode.LOGIC;
  if (input.severity === 'minor') return ErrorCode.CALC;
  return ErrorCode.OTHER;
}

export function mapMisconceptionsToErrorCodes(
  misconceptions: CorrectorEvidenceBlock['misconceptions'],
  conceptualWeaknesses?: HomeworkMarkingWithEvidence['conceptualWeaknesses'],
): ErrorCode[] {
  const codes = new Set<ErrorCode>();
  for (const m of misconceptions ?? []) {
    codes.add(resolveErrorCodeFromMisconception(m));
  }
  if (!codes.size) {
    for (const w of conceptualWeaknesses ?? []) {
      codes.add(
        resolveErrorCodeFromMisconception({
          area: w.area,
          severity: w.severity,
        }),
      );
    }
  }
  return [...codes];
}

function push(
  rows: EvidenceDimensionInput[],
  family: EvidenceFamily,
  dimension: string,
  value: string,
  opts?: { score?: number | null; confidence?: number | null; evidenceRefs?: string[]; rawNote?: string | null },
) {
  rows.push({
    family,
    dimension,
    value: value || 'unknown',
    score: opts?.score ?? null,
    confidence: clamp01(opts?.confidence),
    evidenceRefs: opts?.evidenceRefs,
    rawNote: opts?.rawNote ?? null,
  });
}

/**
 * Flatten corrector marking + derived behavioral context into observation rows.
 */
export function buildHomeworkEvidenceObservations(input: {
  marking: HomeworkMarkingWithEvidence;
  extractionConfidence?: number | null;
  performanceRatio: number;
  hasStudentWork: boolean;
  chapterLabel?: string | null;
  /** Ontology chapter code when known at observation build time. */
  chapterCode?: string | null;
  conceptLabel?: string | null;
  behavioral: BehavioralContext;
  provenanceOverride?: {
    extractedBy?: string;
    extractionModelVersion?: string;
    promptVersion?: string;
  };
}): EvidenceDimensionInput[] {
  const rows: EvidenceDimensionInput[] = [];
  const marking = input.marking;
  const evidence = marking.evidence ?? {};
  const conf = evidence.confidences ?? {};
  const ocrConf = clamp01(conf.ocr ?? input.extractionConfidence, 0.5);
  const llmConf = clamp01(conf.llm, 0.7);
  const overallConf = clamp01(conf.overall ?? Math.min(ocrConf, llmConf), 0.6);
  const presentationConf = clamp01(evidence.presentation?.confidence, overallConf);

  // Metadata
  push(rows, 'metadata', 'subject', 'math', { confidence: 0.95 });
  push(rows, 'metadata', 'chapter', input.chapterLabel?.trim() || 'unknown', {
    confidence: input.chapterLabel ? 0.8 : 0.2,
  });
  if (input.chapterCode?.trim()) {
    push(rows, 'metadata', 'chapter_code', input.chapterCode.trim(), { confidence: 0.9 });
  }
  push(rows, 'metadata', 'concept', input.conceptLabel?.trim() || 'unknown', {
    confidence: input.conceptLabel ? 0.85 : 0.2,
  });
  push(rows, 'metadata', 'skill', 'problem_solving', { confidence: 0.5 });
  push(rows, 'metadata', 'submission_type', 'handwritten_notebook', { confidence: 0.95 });

  // Performance
  const ratio = input.performanceRatio;
  const classification =
    !input.hasStudentWork || ratio <= 0
      ? 'blank'
      : ratio >= 0.85
        ? 'full'
        : ratio > 0
          ? 'partial'
          : 'zero';
  push(rows, 'performance', 'marks_ratio', String(Math.round(ratio * 100) / 100), {
    score: ratio,
    confidence: overallConf,
  });
  push(rows, 'performance', 'final_answer_correct', boolValue(marking.finalAnswerCorrect), {
    confidence: marking.finalAnswerCorrect == null ? 0.3 : overallConf,
  });
  push(rows, 'performance', 'completion_status', classification === 'blank' ? 'incomplete' : 'attempted', {
    confidence: 0.9,
  });
  push(rows, 'performance', 'attempt_classification', classification, { confidence: 0.9 });

  // Process
  const process = evidence.process ?? {};
  push(rows, 'process', 'step_count', String(process.stepCount ?? 'unknown'), {
    score: typeof process.stepCount === 'number' ? process.stepCount : null,
    confidence: typeof process.stepCount === 'number' ? llmConf : 0.25,
  });
  push(rows, 'process', 'missing_steps', (process.missingSteps ?? []).length ? 'present' : 'none', {
    confidence: llmConf,
    evidenceRefs: process.missingSteps,
    rawNote: (process.missingSteps ?? []).join('; ') || null,
  });
  push(rows, 'process', 'step_sequence_quality', boolValue(process.stepSequenceCorrect), {
    confidence: process.stepSequenceCorrect == null ? 0.25 : llmConf,
  });
  push(rows, 'process', 'solution_complete', boolValue(process.isComplete), {
    confidence: process.isComplete == null ? 0.25 : llmConf,
  });
  push(rows, 'process', 'has_student_work', boolValue(process.hasStudentWork ?? input.hasStudentWork), {
    confidence: 0.95,
  });

  // Reasoning dimensions (ensure all required dims present)
  const dimMap = new Map((evidence.dimensions ?? []).map((d) => [d.dimension, d]));
  for (const dim of REASONING_DIMENSIONS) {
    const found = dimMap.get(dim);
    push(rows, 'reasoning', dim, found?.value ?? 'unknown', {
      score: found?.score ?? null,
      confidence: found ? clamp01(found.confidence, llmConf) : 0.2,
      evidenceRefs: found?.evidence ? [found.evidence] : undefined,
      rawNote: found?.evidence ?? null,
    });
  }

  // Misconceptions
  const misconceptions = evidence.misconceptions?.length
    ? evidence.misconceptions
    : (marking.conceptualWeaknesses ?? []).map((w) => ({
        area: w.area,
        description: w.description,
        severity: w.severity,
        evidence: w.evidence,
        errorCode: null as string | null,
      }));
  if (!misconceptions.length) {
    push(rows, 'misconception', 'error_present', 'false', { confidence: overallConf });
  } else {
    push(rows, 'misconception', 'error_present', 'true', { confidence: overallConf });
    for (const m of misconceptions) {
      const code = resolveErrorCodeFromMisconception(m);
      push(rows, 'misconception', 'error_code', code, {
        confidence: llmConf,
        rawNote: m.description ?? m.area ?? null,
        evidenceRefs: m.evidence ? [m.evidence] : undefined,
      });
      if (m.severity) {
        push(rows, 'misconception', 'severity', m.severity, {
          confidence: llmConf,
          rawNote: m.area ?? null,
        });
      }
    }
  }

  // Cognitive
  const cognitive = evidence.cognitive ?? {};
  push(rows, 'cognitive', 'bloom_level', cognitive.bloomLevel || 'unknown', {
    confidence: cognitive.bloomLevel ? llmConf : 0.2,
  });
  push(rows, 'cognitive', 'conceptual_understanding', cognitive.conceptualUnderstanding || 'unknown', {
    confidence: cognitive.conceptualUnderstanding ? llmConf : 0.2,
  });
  push(rows, 'cognitive', 'procedural_understanding', cognitive.proceduralUnderstanding || 'unknown', {
    confidence: cognitive.proceduralUnderstanding ? llmConf : 0.2,
  });
  push(rows, 'cognitive', 'strategy_used', cognitive.strategyUsed || 'unknown', {
    confidence: cognitive.strategyUsed ? llmConf : 0.2,
  });
  push(rows, 'cognitive', 'error_recovery', cognitive.errorRecovery || 'unknown', {
    confidence: cognitive.errorRecovery ? llmConf : 0.2,
  });

  // Presentation
  const presentation = evidence.presentation ?? {};
  push(rows, 'presentation', 'handwriting_readability', String(presentation.neatnessScore ?? 'unknown'), {
    score: presentation.neatnessScore ?? null,
    confidence: presentation.neatnessScore == null ? 0.2 : presentationConf,
  });
  push(rows, 'presentation', 'notation_correct', boolValue(presentation.notationCorrect), {
    confidence: presentation.notationCorrect == null ? 0.2 : presentationConf,
  });
  push(rows, 'presentation', 'step_separation', presentation.stepSeparation || 'unknown', {
    confidence: presentation.stepSeparation ? presentationConf : 0.2,
  });
  push(rows, 'presentation', 'overall_presentation', String(presentation.overallPresentationScore ?? 'unknown'), {
    score: presentation.overallPresentationScore ?? null,
    confidence: presentation.overallPresentationScore == null ? 0.2 : presentationConf,
  });

  // Behavioral (derived — never invent live timing)
  const b = input.behavioral;
  push(rows, 'behavioral', 'submitted_before_deadline', boolValue(b.submittedBeforeDeadline), {
    confidence: b.submittedBeforeDeadline == null ? 0.2 : 0.99,
  });
  push(rows, 'behavioral', 'submission_delay_hours', String(b.submissionDelayHours ?? 'unknown'), {
    score: b.submissionDelayHours,
    confidence: b.submissionDelayHours == null ? 0.2 : 0.99,
  });
  push(rows, 'behavioral', 'resubmit_count', String(b.resubmitCount), {
    score: b.resubmitCount,
    confidence: 0.99,
  });
  push(rows, 'behavioral', 'returned_then_resubmitted', boolValue(b.returnedThenResubmitted), {
    confidence: 0.95,
  });
  push(rows, 'behavioral', 'improvement_vs_prior', b.improvementVsPrior || 'unknown', {
    confidence: b.improvementVsPrior ? 0.7 : 0.3,
  });

  // AI confidence
  push(rows, 'ai_confidence', 'ocr_confidence', String(ocrConf), { score: ocrConf, confidence: 1 });
  push(rows, 'ai_confidence', 'llm_parsing_confidence', String(llmConf), { score: llmConf, confidence: 1 });
  push(rows, 'ai_confidence', 'overall_evidence_confidence', String(overallConf), {
    score: overallConf,
    confidence: 1,
  });

  // Provenance
  const prov = evidence.provenance ?? {};
  const extractedBy = input.provenanceOverride?.extractedBy ?? prov.extractedBy ?? 'corrector';
  const modelVersion =
    input.provenanceOverride?.extractionModelVersion ??
    prov.extractionModelVersion ??
    EVIDENCE_MODEL_VERSION;
  const promptVersion =
    input.provenanceOverride?.promptVersion ?? prov.promptVersion ?? EVIDENCE_PROMPT_VERSION;
  push(rows, 'provenance', 'extracted_by', extractedBy, { confidence: 1 });
  push(rows, 'provenance', 'extraction_model_version', modelVersion, { confidence: 1 });
  push(rows, 'provenance', 'prompt_version', promptVersion, { confidence: 1 });
  push(rows, 'provenance', 'schema_version', EVIDENCE_SCHEMA_VERSION, { confidence: 1 });

  // Future signals (observations only)
  push(rows, 'future_signal', 'error_repeated', boolValue(b.errorRepeated), { confidence: 0.85 });
  push(rows, 'future_signal', 'similar_error_as_prior', boolValue(b.similarErrorAsPrior), {
    confidence: 0.85,
  });
  push(rows, 'future_signal', 'needs_remediation', boolValue(b.needsRemediation), {
    confidence: overallConf,
  });

  return rows;
}

export function wrapHomeworkEvidenceEnvelope<T extends Record<string, unknown>>(data: T) {
  return {
    schemaVersion: MEMORY_SCHEMA_VERSIONS.homeworkEvidence,
    modelVersion: EVIDENCE_MODEL_VERSION,
    promptVersion: EVIDENCE_PROMPT_VERSION,
    ...data,
  };
}

export function deriveBehavioralFromSubmission(input: {
  dueAt?: Date | null;
  submittedAt?: Date | null;
  resubmitCount?: number | null;
  status?: string | null;
  reopenedAfterReturn?: boolean | null;
  priorPerformanceRatio?: number | null;
  currentPerformanceRatio: number;
  priorErrorCodes?: string[];
  currentErrorCodes: string[];
}): BehavioralContext {
  let submittedBeforeDeadline: boolean | null = null;
  let submissionDelayHours: number | null = null;
  if (input.dueAt && input.submittedAt) {
    const delayMs = input.submittedAt.getTime() - input.dueAt.getTime();
    submissionDelayHours = Math.round((delayMs / 3_600_000) * 10) / 10;
    submittedBeforeDeadline = delayMs <= 0;
  }

  const intersection = (input.priorErrorCodes ?? []).filter((c) =>
    input.currentErrorCodes.includes(c),
  );
  const errorRepeated = intersection.length > 0;
  const similarErrorAsPrior = errorRepeated;

  let improvementVsPrior: string | null = null;
  if (typeof input.priorPerformanceRatio === 'number') {
    const delta = input.currentPerformanceRatio - input.priorPerformanceRatio;
    if (delta > 0.1) improvementVsPrior = 'improved';
    else if (delta < -0.1) improvementVsPrior = 'regressed';
    else improvementVsPrior = 'stable';
  }

  const needsRemediation =
    input.currentPerformanceRatio < 0.7 || input.currentErrorCodes.includes('CON');

  return {
    submittedBeforeDeadline,
    submissionDelayHours,
    resubmitCount: input.resubmitCount ?? 0,
    returnedThenResubmitted: input.reopenedAfterReturn === true,
    improvementVsPrior,
    errorRepeated,
    similarErrorAsPrior,
    needsRemediation,
  };
}
