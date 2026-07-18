/** HITL grading artifacts stored on AssignmentSubmission.gradingArtifacts only. */

export type MarkingPromptArtifact = {
  questionNumber: string;
  prompt: string;
};

export type GradingArtifacts = {
  rawAnswerSheetOcr?: string;
  ocrCapturedAt?: string;
  markingPrompts?: MarkingPromptArtifact[];
  promptsCapturedAt?: string;
};

export function parseGradingArtifacts(raw: unknown): GradingArtifacts {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const artifacts: GradingArtifacts = {};
  if (typeof obj.rawAnswerSheetOcr === 'string') {
    artifacts.rawAnswerSheetOcr = obj.rawAnswerSheetOcr;
  }
  if (typeof obj.ocrCapturedAt === 'string') {
    artifacts.ocrCapturedAt = obj.ocrCapturedAt;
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
