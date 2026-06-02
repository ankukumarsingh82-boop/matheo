export function clampConfidence(value?: number | null): number | null {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function clampSelfConfidenceScore(value?: number | null): number | null {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  return Math.max(1, Math.min(5, Math.round(value)));
}

export function selfConfidenceScoreFromConfidence(value?: number | null): number | null {
  const confidence = clampConfidence(value);
  if (confidence === null) return null;
  if (confidence === 0) return 1;
  return Math.min(5, Math.ceil(confidence / 20));
}

export function confidenceFromSelfConfidenceScore(value?: number | null): number | null {
  const score = clampSelfConfidenceScore(value);
  if (score === null) return null;
  return (score - 1) * 25;
}

export function normalizeConfidencePair(input: {
  confidence?: number | null;
  selfConfidenceScore?: number | null;
}) {
  const confidence = clampConfidence(input.confidence);
  if (confidence !== null) {
    return {
      confidence,
      selfConfidenceScore: selfConfidenceScoreFromConfidence(confidence),
    };
  }

  const selfConfidenceScore = clampSelfConfidenceScore(input.selfConfidenceScore);
  if (selfConfidenceScore !== null) {
    return {
      confidence: confidenceFromSelfConfidenceScore(selfConfidenceScore),
      selfConfidenceScore,
    };
  }

  return {
    confidence: null,
    selfConfidenceScore: null,
  };
}
