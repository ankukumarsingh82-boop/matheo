/**
 * Universal cognitive evidence dimensions for homework (and later any subject).
 * Store observations against these dimensions — never topic-specific boolean columns.
 */

export const EVIDENCE_SCHEMA_VERSION = 'homework-evidence@2' as const;
export const EVIDENCE_PROMPT_VERSION = 'corrector-evidence@1' as const;
export const EVIDENCE_MODEL_VERSION = 'universal-cognition@1' as const;

export const EVIDENCE_FAMILIES = [
  'metadata',
  'performance',
  'process',
  'reasoning',
  'misconception',
  'cognitive',
  'presentation',
  'behavioral',
  'ai_confidence',
  'provenance',
  'future_signal',
] as const;

export type EvidenceFamily = (typeof EVIDENCE_FAMILIES)[number];

/** Required reasoning dimensions every homework grade should attempt to fill. */
export const REASONING_DIMENSIONS = [
  'problem_understanding',
  'concept_application',
  'procedure_strategy',
  'logical_reasoning',
  'rule_application',
  'state_transformation',
  'computation_accuracy',
  'representation_quality',
  'solution_quality',
] as const;

export type ReasoningDimension = (typeof REASONING_DIMENSIONS)[number];

export const PERFORMANCE_DIMENSIONS = [
  'marks_ratio',
  'final_answer_correct',
  'completion_status',
  'attempt_classification',
] as const;

export const PROCESS_DIMENSIONS = [
  'step_count',
  'missing_steps',
  'step_sequence_quality',
  'solution_complete',
  'has_student_work',
] as const;

export const COGNITIVE_DIMENSIONS = [
  'bloom_level',
  'conceptual_understanding',
  'procedural_understanding',
  'strategy_used',
  'error_recovery',
] as const;

export const PRESENTATION_DIMENSIONS = [
  'handwriting_readability',
  'notation_correct',
  'step_separation',
  'overall_presentation',
] as const;

export const BEHAVIORAL_DIMENSIONS = [
  'submitted_before_deadline',
  'submission_delay_hours',
  'resubmit_count',
  'returned_then_resubmitted',
  'improvement_vs_prior',
] as const;

export const AI_CONFIDENCE_DIMENSIONS = [
  'ocr_confidence',
  'llm_parsing_confidence',
  'overall_evidence_confidence',
] as const;

export const PROVENANCE_DIMENSIONS = [
  'extracted_by',
  'extraction_model_version',
  'prompt_version',
  'schema_version',
] as const;

export const FUTURE_SIGNAL_DIMENSIONS = [
  'error_repeated',
  'similar_error_as_prior',
  'needs_remediation',
] as const;

export const METADATA_DIMENSIONS = [
  'subject',
  'chapter',
  'concept',
  'skill',
  'submission_type',
] as const;

/** Closed evidenceType values written to ConceptEvidence for homework. */
export const HOMEWORK_EVIDENCE_TYPES = {
  homeworkGraded: 'homework_graded',
  homeworkDimensionRollup: 'homework_dimension_rollup',
} as const;

/**
 * Map free-text / weakness area hints → ErrorCode.
 * Prefer exact ErrorCode names when the LLM emits them.
 */
export const MISCONCEPTION_TO_ERROR_CODE: Record<string, string> = {
  sign: 'SIGN',
  sign_error: 'SIGN',
  algebra: 'ALG',
  algebraic: 'ALG',
  concept: 'CON',
  conceptual: 'CON',
  formula: 'FORMULA',
  graph: 'GRAPH',
  unit: 'UNIT',
  calc: 'CALC',
  calculation: 'CALC',
  arithmetic: 'CALC',
  logic: 'LOGIC',
  logical: 'LOGIC',
  misinterpretation: 'MISINTERPRETATION',
  notation: 'NOTATION',
  incomplete: 'INCOMPLETE_REASONING',
  incomplete_reasoning: 'INCOMPLETE_REASONING',
  diagram: 'DIAGRAM_READ',
  theorem: 'MISSING_THEOREM',
  transposition: 'ALG',
  isolation: 'ALG',
  variable_isolation: 'ALG',
};

export const VALID_ERROR_CODES = new Set([
  'SIGN',
  'ALG',
  'CON',
  'FORMULA',
  'GRAPH',
  'UNIT',
  'CALC',
  'LOGIC',
  'TIME',
  'OTHER',
  'QUESTION_COPY',
  'MISINTERPRETATION',
  'MISSING_THEOREM',
  'NOTATION',
  'INCOMPLETE_REASONING',
  'DIAGRAM_READ',
]);
