export type OrchestratorTactic = 'PROBE' | 'HINT' | 'REPAIR' | 'CHALLENGE' | 'META';
export type AbBucket = 'control' | 'orchestrator';

export interface WeakConceptRow {
  conceptId: string;
  code: string;
  name: string | null;
  masteryScore: number;
  pLearned: number | null;
}

export interface ActiveErrorPatternRow {
  id: string;
  errorCode: string;
  conceptId: string;
  status: string;
  frequency: number;
  recentFrequency: number;
  severity: string;
}

export interface ReviewQueueRow {
  id: string;
  problemId: string;
  nextReviewAt: string | null;
}

export interface RecentAttemptRow {
  isCorrect: boolean;
  hintUsed: boolean;
  durationSec: number;
}

export interface TutoringStateSnapshot {
  orchestratorEnabled: boolean;
  abBucket: AbBucket;
  tactic: OrchestratorTactic;
  perspective: string;
  maxHintLevel: number;
  reason: string;
  weakConcepts: WeakConceptRow[];
  activeErrorPatterns: ActiveErrorPatternRow[];
  zpdChapterCode: string | null;
  zpdConceptName: string | null;
  repairContent: unknown | null;
  catalogSize: number;
  reviewQueue: ReviewQueueRow[];
  recentAttempts: RecentAttemptRow[];
}
