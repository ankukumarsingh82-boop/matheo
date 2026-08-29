export type KbLibraryBook = {
  documentId: string;
  title: string;
  classLevel: string;
  subject: string;
  chapterCount: number;
};

export type KbChapter = {
  id: string;
  documentId: string;
  chapterNumber: number;
  title: string;
  questionCount: number;
  bookLabel?: string;
  partLabel?: string;
};

/** NCERT-unified chapter for Quick Generate only (may span multiple PDFs). */
export type KbCanonicalChapter = {
  id: string;
  canonicalChapterId: string;
  chapterNumber: number;
  title: string;
  questionCount: number;
  bookLabel?: string;
  partLabel?: string;
  board?: string;
};

export type KbChapterSelection = {
  documentId: string;
  chapterNumber: number;
  canonicalChapterId?: string;
  /** 0 = preferred source (new ingest). Higher = fallback books. */
  sortOrder?: number;
  /** Higher weight lists first within the same sortOrder (RD Sharma vs exercise PDFs). */
  weight?: number;
};

export type KbChapterQuestionStat = {
  documentId: string;
  chapterNumber: number;
  concept: string;
  questionType: string;
  count: number;
};

export type KbConceptBlueprint = {
  concept: string;
  weight: number;
};

export type KbQuestionRow = {
  id: string;
  documentId: string;
  chapterNumber: number;
  questionType: string;
  difficulty: string | null;
  bloomLevel: string | null;
  primaryConcept: string | null;
  reasoningGraph: string | null;
  duplicateCluster: number | null;
  qualityScore: number | null;
  marks: number | null;
  expectedTimeSec: number | null;
  body: string;
  answer: string | null;
  options: unknown;
  subQuestions: unknown;
  concepts: string[];
  confidence: number | null;
  imageUrl?: string | null;
  imageRequired?: boolean | null;
  diagrams?: unknown;
  diagramDescription?: string | null;
  casePassage?: string | null;
};


export type KbBrowseRankRow = {
  id: string;
  documentId: string;
  chapterNumber: number;
  questionType: string;
  difficulty: string | null;
  bloomLevel: string | null;
  primaryConcept: string | null;
  qualityScore: number | null;
  confidence: number | null;
  options: unknown;
};

export type KbSlotQuery = {
  documentId?: string;
  chapterNumbers?: number[];
  chapterSelections?: KbChapterSelection[];
  concept?: string;
  /** Primary type (kept for callers); prefer questionTypes when set. */
  questionType: string;
  /** When set, matches any of these KB question_type values. */
  questionTypes?: string[];
  difficultyBands: string[];
  /** When set, only these difficulty values (plus NULL if allowNullDifficulty). */
  requiredDifficulties?: string[];
  allowNullDifficulty?: boolean;
  marksMin?: number;
  marksMax?: number;
  maxTimeSec?: number;
  minTimeSec?: number;
  excludeIds: string[];
  limit?: number;
};
