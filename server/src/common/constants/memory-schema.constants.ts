/**
 * Versioned JSON contracts for the student memory platform.
 * Bump a version when the shape of that payload changes — never mutate in place.
 */
export const MEMORY_SCHEMA_VERSIONS = {
  learningEventPayload: 'learning-event@1',
  conceptEvidenceMetadata: 'concept-evidence@1',
  attemptObservation: 'attempt-observation@1',
  /** @deprecated prefer homeworkEvidence for new writes */
  homeworkMarking: 'homework-marking@1',
  /** Full universal evidence envelope on Attempt / AssignmentQuestionGrade */
  homeworkEvidence: 'homework-evidence@2',
  correctorMarking: 'corrector-marking@1',
  studentAnswerCopyMetadata: 'answer-copy@1',
  studentEvidenceObservation: 'evidence-observation@1',
} as const;

export type MemorySchemaKey = keyof typeof MEMORY_SCHEMA_VERSIONS;

export const MASTERY_MODEL_VERSIONS = {
  /** Current concept-level cache produced by MasteryTrajectoryService */
  conceptTrajectory: 'concept-trajectory@1',
  /** Unit-level BKT cache produced by MasteryAttemptListener */
  unitSnapshot: 'unit-bkt@1',
} as const;

export type MasteryModelKey = keyof typeof MASTERY_MODEL_VERSIONS;
