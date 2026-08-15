export const WORKING_MEMORY_VERSION = 'working-memory@1';
export const WORKING_MEMORY_MAX_ACTIVE_ITEMS = 30;
export const WORKING_MEMORY_RELEVANT_SUBMISSIONS = 5;
export const WORKING_MEMORY_STALE_DAYS = 30;

export type WorkingMemoryStatus =
  | 'emerging'
  | 'active'
  | 'improving'
  | 'stable'
  | 'resolved'
  | 'stale';

export type WorkingMemoryTrend = 'negative' | 'positive' | 'flat';

export type WorkingMemoryItemType = 'weakness' | 'misconception' | 'strength';
export type WorkingMemoryTargetType = 'concept' | 'skill' | 'misconception' | 'strength';

export type WorkingMemoryItem = {
  memoryType: WorkingMemoryItemType;
  targetType: WorkingMemoryTargetType;
  targetId: string;
  claim: string;
  status: WorkingMemoryStatus;
  trend: WorkingMemoryTrend;
  confidence: number;
  evidenceCount: number;
  recentEvidenceCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  sourceAttemptIds: string[];
  sourceSubmissionIds: string[];
  chapterCode?: string | null;
};

export type WorkingMemoryChapterState = {
  chapterCode: string;
  title: string;
  activeWeaknesses: WorkingMemoryItem[];
  activeMisconceptions: WorkingMemoryItem[];
  strengths: WorkingMemoryItem[];
  trend: 'declining' | 'improving' | 'stable' | 'mixed' | 'unknown';
  lastActivityAt: string | null;
};

export type WorkingMemoryState = {
  global: {
    activePriorities: WorkingMemoryItem[];
    recentStrengths: WorkingMemoryItem[];
    recentLearningChanges: string[];
  };
  chapters: Record<string, WorkingMemoryChapterState>;
  teachingContext: {
    topPriorities: WorkingMemoryItem[];
    recommendedDifficulty: 'easy' | 'medium' | 'hard' | null;
    recommendedFocus: string[];
  };
};

export type WorkingMemorySignal = {
  chapterCode: string;
  chapterTitle: string;
  attemptId: string;
  submissionId: string;
  observedAt: string;
  polarity: 'support' | 'refute';
  targetType: WorkingMemoryTargetType;
  targetId: string;
  label: string;
  performanceRatio?: number | null;
  /** From consolidated frequency patterns — boosts confidence. */
  patternBoost?: boolean;
};

export function emptyWorkingMemoryState(): WorkingMemoryState {
  return {
    global: {
      activePriorities: [],
      recentStrengths: [],
      recentLearningChanges: [],
    },
    chapters: {},
    teachingContext: {
      topPriorities: [],
      recommendedDifficulty: null,
      recommendedFocus: [],
    },
  };
}

export function templateClaim(
  memoryType: WorkingMemoryItemType,
  label: string,
): string {
  const clean = (label || '').trim() || 'unknown target';
  if (memoryType === 'misconception') return `Active misconception: ${clean}.`;
  if (memoryType === 'strength') return `Strength: ${clean}.`;
  return `Student struggles with ${clean}.`;
}
