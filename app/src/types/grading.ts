export type GradingSummary = {
  studentName: string;
  assignmentTitle: string;
  scoreEarned: number;
  scorePossible: number;
  scorePercent: number;
  letterBand: string;
  submittedAt: string | null;
  gradedAt: string;
  verdict: string;
  attempt: {
    attempted: number;
    totalQuestions: number;
    fullCount: number;
    partialCount: number;
    zeroCount: number;
    blankCount: number;
  };
  strength: string;
  priorityGap: string;
  weakConcepts: Array<{ area: string; severity: string }>;
  lostMarks: Array<{ questionNumber: string; awarded: number; max: number; reason: string }>;
  nextStep: string;
  flags: string[];
  reviewStatus: 'PENDING' | 'APPROVED';
  autoRelease: boolean;
};

export type TeacherGradingReportItem = {
  questionNumber: string;
  awardedMarks: number | null;
  maxMarks: number;
  feedback: string;
  prompt?: string;
  extractedAnswer?: string | null;
  studentWork?: string | null;
  markingRationale?: string;
  strengths?: string[];
  conceptualWeaknesses?: Array<{
    area: string;
    description: string;
    severity: 'minor' | 'moderate' | 'major';
    evidence?: string;
    remediation?: string;
  }>;
  confidence?: number | null;
  improvementFocus?: string;
  firstErrorStep?: string | null;
  solutionFocus?: { stepIds: string[]; note: string } | null;
  modelSolution?: {
    steps: Array<{ id: string; text: string }>;
    finalAnswer?: string | null;
    keyIdea?: string | null;
  } | null;
};

const FLAG_LABELS: Record<string, string> = {
  LOW_OCR_CONFIDENCE: 'Low OCR confidence',
  INCOMPLETE_SUBMISSION: 'Incomplete submission',
  NEEDS_MANUAL_REVIEW: 'Needs manual review',
  NO_ANSWER_KEY: 'No answer key',
  SOLUTIONS_INCOMPLETE: 'Solutions incomplete',
};

export function formatGradingFlag(flag: string): string {
  return FLAG_LABELS[flag] ?? flag.replaceAll('_', ' ').toLowerCase();
}

const SEVERITY_CLASS: Record<string, string> = {
  minor: 'severity-minor',
  moderate: 'severity-moderate',
  major: 'severity-major',
};

export function severityClass(severity: string): string {
  return SEVERITY_CLASS[severity.toLowerCase()] ?? '';
}
