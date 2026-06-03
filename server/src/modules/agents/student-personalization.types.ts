export type PersonalizationLang = 'en' | 'hi' | 'ko';

export interface StudentPersonalizationV1 {
  schemaVersion: '1.0';
  generatedAt: string;
  core: StudentPersonalizationCore;
  extended: StudentPersonalizationExtended;
  hintsForAgent: StudentPersonalizationHints;
}

export interface StudentPersonalizationCore {
  userId: string;
  grade: string | null;
  lang: PersonalizationLang;
  curriculum: string | null;
  weakConcepts: Array<{
    code: string;
    name?: string | null;
    masteryScore: number;
    pLearned: number | null;
  }>;
  activeErrorCodes: string[];
  recentAttempts: Array<{
    isCorrect: boolean;
    durationSec: number;
    hintUsed: boolean;
  }>;
  weeklyReportSummary: string | null;
  orchestratorTactic: string;
  maxHintLevel: number;
  policyReason: string;
}

export interface StudentPersonalizationExtended {
  orchestratorEnabled: boolean;
  abBucket: 'control' | 'orchestrator';
  perspective: string;
  zpdChapterCode: string | null;
  zpdConceptName: string | null;
  weakConceptsDetailed: Array<{
    conceptId: string;
    code: string;
    masteryScore: number;
    pLearned: number | null;
  }>;
  activeErrorPatterns: Array<{
    id: string;
    errorCode: string;
    conceptId: string;
    status: string;
    frequency: number;
    recentFrequency: number;
    severity: string;
  }>;
  repairContent: unknown | null;
  catalogSize: number;
  reviewQueue: Array<{
    id: string;
    problemId: string;
    nextReviewAt: string | null;
  }>;
}

export interface StudentPersonalizationHints {
  suggestedSystemInstructions: string;
  doNotRevealAnswers: true;
  untrustedContext: {
    policyReason: string | null;
    weeklyReportSummary: string | null;
    zpdConceptName: string | null;
  };
}
