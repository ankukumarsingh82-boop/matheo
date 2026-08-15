/** HITL grading artifacts stored on AssignmentSubmission.gradingArtifacts only. */

export type MarkingPromptArtifact = {
  questionNumber: string;
  prompt: string;
};

export type ExtractedAnswerArtifact = {
  questionNumber: string;
  questionLabel?: string;
  studentWork?: string | null;
  studentAnswer?: string | null;
  hasStudentWork?: boolean;
  confidence?: number | null;
};

export type ExtractionTelemetryArtifact = {
  extractionPath?: string;
  sliceCoverage?: number;
  groundingFailures?: number;
};

export type QuestionMappingArtifact = {
  questionNumber: string;
  matchedBy: string | null;
  extractionConfidence?: number | null;
  hasStudentWork: boolean;
  noAttempt: boolean;
  studentWork?: string | null;
  studentAnswer?: string | null;
  ocrSliceText?: string | null;
};

export type GradingArtifacts = {
  rawAnswerSheetOcr?: string;
  ocrRawText?: string;
  ocrLatex?: string;
  ocrStems?: unknown[];
  ocrCapturedAt?: string;

  cleanedAnswerSheetOcr?: string;
  cleanedOcrCapturedAt?: string;

  slices?: Record<string, string>;
  sliceHints?: string;
  slicerCapturedAt?: string;

  extractedAnswers?: ExtractedAnswerArtifact[];
  extractionTelemetry?: ExtractionTelemetryArtifact;
  extractCapturedAt?: string;

  questionMapping?: QuestionMappingArtifact[];
  mappingCapturedAt?: string;

  markingPrompts?: MarkingPromptArtifact[];
  promptsCapturedAt?: string;
};

function parseExtractedAnswers(raw: unknown): ExtractedAnswerArtifact[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items = raw
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      if (typeof row.questionNumber !== 'string') return null;
      const item: ExtractedAnswerArtifact = { questionNumber: row.questionNumber };
      if (typeof row.questionLabel === 'string') item.questionLabel = row.questionLabel;
      if (row.studentWork === null || typeof row.studentWork === 'string') {
        item.studentWork = row.studentWork as string | null;
      }
      if (row.studentAnswer === null || typeof row.studentAnswer === 'string') {
        item.studentAnswer = row.studentAnswer as string | null;
      }
      if (typeof row.hasStudentWork === 'boolean') item.hasStudentWork = row.hasStudentWork;
      if (row.confidence === null || typeof row.confidence === 'number') {
        item.confidence = row.confidence as number | null;
      }
      return item;
    })
    .filter((entry): entry is ExtractedAnswerArtifact => entry != null);
  return items;
}

function parseQuestionMapping(raw: unknown): QuestionMappingArtifact[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items = raw
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      if (typeof row.questionNumber !== 'string') return null;
      const item: QuestionMappingArtifact = {
        questionNumber: row.questionNumber,
        matchedBy: typeof row.matchedBy === 'string' ? row.matchedBy : null,
        hasStudentWork: row.hasStudentWork === true,
        noAttempt: row.noAttempt === true,
      };
      if (row.extractionConfidence === null || typeof row.extractionConfidence === 'number') {
        item.extractionConfidence = row.extractionConfidence as number | null;
      }
      if (row.studentWork === null || typeof row.studentWork === 'string') {
        item.studentWork = row.studentWork as string | null;
      }
      if (row.studentAnswer === null || typeof row.studentAnswer === 'string') {
        item.studentAnswer = row.studentAnswer as string | null;
      }
      if (row.ocrSliceText === null || typeof row.ocrSliceText === 'string') {
        item.ocrSliceText = row.ocrSliceText as string | null;
      }
      return item;
    })
    .filter((entry): entry is QuestionMappingArtifact => entry != null);
  return items;
}

function parseSlices(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

function parseExtractionTelemetry(raw: unknown): ExtractionTelemetryArtifact | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const row = raw as Record<string, unknown>;
  const telemetry: ExtractionTelemetryArtifact = {};
  if (typeof row.extractionPath === 'string') telemetry.extractionPath = row.extractionPath;
  if (typeof row.sliceCoverage === 'number') telemetry.sliceCoverage = row.sliceCoverage;
  if (typeof row.groundingFailures === 'number') telemetry.groundingFailures = row.groundingFailures;
  return telemetry;
}

export function parseGradingArtifacts(raw: unknown): GradingArtifacts {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const artifacts: GradingArtifacts = {};
  if (typeof obj.rawAnswerSheetOcr === 'string') {
    artifacts.rawAnswerSheetOcr = obj.rawAnswerSheetOcr;
  }
  if (typeof obj.ocrRawText === 'string') {
    artifacts.ocrRawText = obj.ocrRawText;
  }
  if (typeof obj.ocrLatex === 'string') {
    artifacts.ocrLatex = obj.ocrLatex;
  }
  if (Array.isArray(obj.ocrStems)) {
    artifacts.ocrStems = obj.ocrStems;
  }
  if (typeof obj.ocrCapturedAt === 'string') {
    artifacts.ocrCapturedAt = obj.ocrCapturedAt;
  }
  if (typeof obj.cleanedAnswerSheetOcr === 'string') {
    artifacts.cleanedAnswerSheetOcr = obj.cleanedAnswerSheetOcr;
  }
  if (typeof obj.cleanedOcrCapturedAt === 'string') {
    artifacts.cleanedOcrCapturedAt = obj.cleanedOcrCapturedAt;
  }
  const slices = parseSlices(obj.slices);
  if (slices) artifacts.slices = slices;
  if (typeof obj.sliceHints === 'string') {
    artifacts.sliceHints = obj.sliceHints;
  }
  if (typeof obj.slicerCapturedAt === 'string') {
    artifacts.slicerCapturedAt = obj.slicerCapturedAt;
  }
  const extracted = parseExtractedAnswers(obj.extractedAnswers);
  if (extracted) artifacts.extractedAnswers = extracted;
  const telemetry = parseExtractionTelemetry(obj.extractionTelemetry);
  if (telemetry) artifacts.extractionTelemetry = telemetry;
  if (typeof obj.extractCapturedAt === 'string') {
    artifacts.extractCapturedAt = obj.extractCapturedAt;
  }
  const mapping = parseQuestionMapping(obj.questionMapping);
  if (mapping) artifacts.questionMapping = mapping;
  if (typeof obj.mappingCapturedAt === 'string') {
    artifacts.mappingCapturedAt = obj.mappingCapturedAt;
  }
  if (Array.isArray(obj.markingPrompts)) {
    artifacts.markingPrompts = obj.markingPrompts
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const row = entry as Record<string, unknown>;
        if (typeof row.questionNumber !== 'string' || typeof row.prompt !== 'string') return null;
        return { questionNumber: row.questionNumber, prompt: row.prompt };
      })
      .filter((entry): entry is MarkingPromptArtifact => entry != null);
  }
  if (typeof obj.promptsCapturedAt === 'string') {
    artifacts.promptsCapturedAt = obj.promptsCapturedAt;
  }
  return artifacts;
}

/** Postgres text/json rejects \\u0000; OCR / rendered prompts sometimes include them. */
export function stripNullBytesForJson<T>(value: T): T {
  if (typeof value === 'string') {
    return (value.includes('\u0000') ? value.replace(/\u0000/g, '') : value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripNullBytesForJson(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = stripNullBytesForJson(nested);
    }
    return out as T;
  }
  return value;
}

export function mergeGradingArtifacts(
  existing: unknown,
  patch: Partial<GradingArtifacts>,
): GradingArtifacts {
  return stripNullBytesForJson({ ...parseGradingArtifacts(existing), ...patch });
}
