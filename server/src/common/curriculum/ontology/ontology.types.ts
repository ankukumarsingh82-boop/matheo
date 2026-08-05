/**
 * Vedora curriculum ontology — TypeScript contracts for JSON storage under
 * `src/common/curriculum/ontology/`.
 *
 * Codes are global. Chapter files reference codes; they do not redefine labels.
 */

export const ONTOLOGY_SCHEMA_VERSION = 'vedora-curriculum-ontology@1' as const;

export type MisconceptionSource = 'observed' | 'canonical';
export type OntologyEntityStatus = 'active' | 'deprecated' | 'pending_review';
export type SeverityDefault = 'minor' | 'moderate' | 'major';

/** Coarse bridge to Prisma ErrorCode — keep in sync with schema.prisma. */
export type MapsToErrorCode =
  | 'SIGN'
  | 'ALG'
  | 'CON'
  | 'FORMULA'
  | 'GRAPH'
  | 'UNIT'
  | 'CALC'
  | 'LOGIC'
  | 'TIME'
  | 'OTHER'
  | 'QUESTION_COPY'
  | 'MISINTERPRETATION'
  | 'MISSING_THEOREM'
  | 'NOTATION'
  | 'INCOMPLETE_REASONING'
  | 'DIAGRAM_READ';

export type GlobalMisconception = {
  code: string;
  label: string;
  description: string;
  exampleWrong?: string;
  exampleRight?: string;
  severityDefault: SeverityDefault;
  mapsToErrorCode: MapsToErrorCode;
  source: MisconceptionSource;
  aliases: string[];
  /** Text used for semantic similarity when attaching the same bucket to a new chapter. */
  embeddingText: string;
  status: OntologyEntityStatus;
  firstSeenInChapterCodes: string[];
};

export type GlobalStrength = {
  code: string;
  label: string;
  description: string;
  aliases: string[];
  embeddingText: string;
  status: OntologyEntityStatus;
  firstSeenInChapterCodes: string[];
};

export type GlobalConcept = {
  code: string;
  label: string;
  description: string;
  primaryChapterCode: string;
  aliases: string[];
  difficulty: 'easy' | 'medium' | 'hard';
  status: OntologyEntityStatus;
};

export type GlobalSkill = {
  code: string;
  label: string;
  learningOutcome: string;
  conceptCode: string;
  /** When set, skill belongs to an explicit Learning Outcome (multi-skill LOs). */
  loCode?: string;
  status: OntologyEntityStatus;
};

export type GlobalLearningOutcome = {
  code: string;
  label: string;
  statement: string;
  conceptCode: string;
  bloomLevel?: 'Remember' | 'Understand' | 'Apply' | 'Analyze' | 'Evaluate' | 'Create';
  status: OntologyEntityStatus;
};

export type GlobalIndicator = {
  code: string;
  label: string;
  description: string;
  evidenceHints: string[];
  status: OntologyEntityStatus;
  /** When true, reuse across chapters (e.g. IND_LOGICAL_PROOF). */
  crossChapter: boolean;
};

export type GlobalRegistry = {
  schemaVersion: typeof ONTOLOGY_SCHEMA_VERSION;
  misconceptions: GlobalMisconception[];
  strengths: GlobalStrength[];
  concepts: GlobalConcept[];
  /** Explicit LOs (Class 10+). Class 11 may omit; exporter synthesizes 1:1 from skills. */
  learningOutcomes?: GlobalLearningOutcome[];
  skills: GlobalSkill[];
  indicators: GlobalIndicator[];
};

/** Append-only public ID map (C0001 / S0001 / M0001 / …). Semantic codes are join keys. */
export const ID_MAP_SCHEMA_VERSION = 'vedora-id-map@1' as const;

export type OntologyIdMap = {
  schemaVersion: typeof ID_MAP_SCHEMA_VERSION | string;
  notes?: string;
  updatedAt?: string;
  counts?: Record<string, number>;
  concepts: Record<string, string>;
  learningOutcomes: Record<string, string>;
  skills: Record<string, string>;
  misconceptions: Record<string, string>;
  strengths: Record<string, string>;
  indicators: Record<string, string>;
};

export type ChapterSkillWiring = {
  skillCode: string;
  misconceptionCodes: string[];
  strengthCodes: string[];
};

export type ChapterLearningOutcomeWiring = {
  loCode: string;
  skills: ChapterSkillWiring[];
};

export type ChapterConceptWiring = {
  conceptCode: string;
  chapterWeight: number;
  /** Preferred for Class 10+: Concept → LO → Skill. */
  learningOutcomes?: ChapterLearningOutcomeWiring[];
  /** Legacy Class 11 flat wiring; still supported. */
  skills?: ChapterSkillWiring[];
};

export type ChapterMasteryTerm = {
  conceptCode: string;
  weight: number;
};

export type ChapterOntology = {
  schemaVersion: typeof ONTOLOGY_SCHEMA_VERSION;
  chapterCode: string;
  ncertClass: string;
  grade: number;
  titleEn: string;
  titleShort?: string;
  bigIdeaEn: string;
  cognitiveLoad: 0 | 1 | 2 | 3;
  estimatedMin: number;
  learningObjectives: string[];
  prerequisiteConceptCodes: string[];
  prerequisiteChapterCodes: string[];
  masteryFormula: {
    type: 'weighted_sum';
    terms: ChapterMasteryTerm[];
  };
  indicatorCodes: string[];
  concepts: ChapterConceptWiring[];
  deferredChapters?: Array<{
    proposedChapterCode: string;
    titleEn: string;
    reason: string;
  }>;
  sourceNotes?: Record<string, string>;
};
