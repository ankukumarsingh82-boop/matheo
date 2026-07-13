export interface ConceptualWeakness {
  area: string;
  description: string;
  severity: 'minor' | 'moderate' | 'major';
  evidence: string;
  remediation: string;
}

export interface AiMarkingResult {
  awardedMarks: number;
  totalMarks: number;
  finalAnswerCorrect: boolean | null;
  overallFeedback: string;
  markingRationale: string;
  strengths: string[];
  conceptualWeaknesses: ConceptualWeakness[];
  improvementFocus: string;
  markingMode?: 'stepwise' | 'holistic' | 'evidence_ledger' | 'deterministic_mcq' | 'no_attempt';
  stepResults?: Array<{
    stepId: string;
    order: number;
    criterion: string;
    maxMarks: number;
    awardedMarks: number;
    status: 'AWARDED' | 'PARTIAL' | 'DEDUCTED' | 'NOT_ATTEMPTED';
    evidenceQuote: string;
    reason: string;
    isSatisfied: boolean;
  }>;
  satisfiedSteps?: string[];
  missingSteps?: string[];
}

export interface ItemResult {
  index: number;
  questionNumber: string;
  question: string;
  extracted: {
    studentWork: string | null;
    studentAnswer: string | null;
    hasStudentWork: boolean;
    extractionConfidence?: number | null;
  };
  marking: AiMarkingResult;
  message: string;
  ocrSliceFallback?: string | null;
}

export interface CandidateMarkResult {
  candidateId: string;
  candidateName: string;
  totalAwarded: number;
  totalPossible: number;
  items: ItemResult[];
}
