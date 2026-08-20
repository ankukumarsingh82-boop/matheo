export type QuickDifficulty = 'easy' | 'medium' | 'hard' | 'mixed';

export type QuickSectionQuestionType = 'mcq' | 'very_short' | 'short' | 'long' | 'case_study';

export type WorksheetSectionSpec = {
  id: string;
  label: string;
  questionType: QuickSectionQuestionType;
  questionCount: number;
  marksPerQuestion: number;
};

export type QuickWorksheetRequest = {
  documentId?: string;
  classLevel: string;
  subject: string;
  classSection?: string;
  chapterNumbers: number[];
  chapterSelections: Array<{
    documentId: string;
    chapterNumber: number;
    canonicalChapterId?: string;
    sortOrder?: number;
  }>;
  difficulty: QuickDifficulty;
  sections: WorksheetSectionSpec[];
  bookTitle?: string;
};

export type PlannerSlot = {
  slotId: string;
  sectionId: string;
  sectionLabel: string;
  sectionQuestionType: QuickSectionQuestionType;
  marksPerQuestion: number;
  documentId: string;
  chapterNumber: number;
  canonicalChapterId?: string;
  sortOrder?: number;
  concept: string;
  targetDifficulty: string;
  slotIndex: number;
};

export type QuickWorksheetQuestion = {
  kbQuestionId: string;
  position: number;
  sectionId: string;
  sectionLabel: string;
  questionType: string;
  marks: number;
  prompt: string;
  answer: string | null;
  options: unknown;
  subQuestions: unknown;
  casePassage?: string | null;
  primaryConcept: string | null;
  bloomLevel: string | null;
  difficulty: string | null;
  chapterNumber: number;
  metadata: Record<string, unknown>;
};

export type QuickGeneratedSection = {
  id: string;
  label: string;
  questionType: string;
  marksPerQuestion: number;
  sectionPoints: number;
  questions: QuickWorksheetQuestion[];
};

export type QuickGeneratedWorksheet = {
  mode: 'quick';
  title: string;
  classLevel: string;
  subject: string;
  difficulty: QuickDifficulty;
  summary: { sectionCount: number; itemCount: number; totalPoints: number };
  sections: QuickGeneratedSection[];
  coverageReport: Array<{ concept: string; planned: number; actual: number }>;
  validation: {
    passed: boolean;
    warnings: string[];
    checks: Record<string, boolean>;
  };
};

export type PlannerContext = {
  request: QuickWorksheetRequest;
  usedQuestionIds: Set<string>;
  usedDuplicateClusters: Set<number>;
  reasoningGraphCounts: Map<string, number>;
  /** Soft anti-repeat (recent) — ranking penalty only. */
  recentUsageIds: Set<string>;
  /**
   * Hard anti-repeat per chapter pool + primary KB type while the class has used
   * <80% of that pool. Keyed by `${chapterPoolKey}::${kbType}`.
   */
  hardExcludeByChapterAndKbType: Map<string, Set<string>>;
};
