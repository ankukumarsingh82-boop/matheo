/**
 * Vedora physics curriculum ontology — TypeScript contracts for JSON under
 * `src/common/curriculum/ontology/physics/`.
 *
 * Pedagogical IDs (C0401, S0401, M0401, C1001, …) are the codes the tagger will see.
 * Database primary keys are namespaced (PC0401, PS0401, PM0401, PC1001, …) so they do not
 * collide with the math catalog's C#### / S#### / M#### public IDs.
 * Representation IDs: R##, R06##, R07##, or R10##.
 */

export const PHYSICS_ONTOLOGY_SCHEMA_VERSION = 'vedora-physics-ontology@1' as const;

export type PhysicsEntityStatus = 'active' | 'deprecated' | 'pending_review';

export type PhysicsSkillType =
  | 'identify'
  | 'calculate'
  | 'interpret'
  | 'construct'
  | 'select'
  | 'apply'
  | 'derive'
  | 'compare'
  | 'explain'
  | 'convert'
  | 'recognize';

export type PhysicsSubConcept = {
  subconceptId: string;
  subconceptCode: string;
  name: string;
  description: string;
  sortOrder: number;
};

export type PhysicsConcept = {
  conceptId: string;
  conceptCode: string;
  conceptName: string;
  description: string;
  importanceWeight: number;
  aliases: string[];
  subconcepts: PhysicsSubConcept[];
};

export type PhysicsSkill = {
  skillId: string;
  skillCode: string;
  skillName: string;
  conceptCode: string;
  subconceptId: string;
  skillType: PhysicsSkillType;
  observableAction: string;
  skillTriggers: string[];
  misconceptionCodes: string[];
  formulaCodes: string[];
  representationIds: string[];
  prerequisiteSkillCodes: string[];
};

export type PhysicsMisconception = {
  misconceptionId: string;
  misconceptionCode: string;
  label: string;
  description: string;
  correctPrinciple: string;
  diagnosticTrigger: string[];
  primaryConceptCode: string;
  mapsToErrorCode?: string;
  aliases: string[];
};

export type PhysicsFormula = {
  formulaId: string;
  formulaCode: string;
  conceptCode: string;
  expression: string;
  variables: Record<string, string>;
  conditions: string;
  units?: string;
};

export type PhysicsRelationType = 'PREREQUISITE' | 'RELATED';

export type PhysicsConceptRelation = {
  fromConceptCode: string;
  toConceptCode: string;
  relationType: PhysicsRelationType;
};

export type PhysicsSkillRelation = {
  fromSkillCode: string;
  toSkillCode: string;
  relationType: PhysicsRelationType;
};

export type PhysicsTaggingExample = {
  id: string;
  prompt: string;
  conceptCode: string;
  subconceptId?: string;
  skillCodes: string[];
  misconceptionCodes: string[];
  formulaCodes?: string[];
  representationIds: string[];
  notes?: string;
};

export type PhysicsRepresentation = {
  representationId: string;
  representationCode: string;
  representationType: string;
  description: string;
};

export type PhysicsChapterOntology = {
  schemaVersion: typeof PHYSICS_ONTOLOGY_SCHEMA_VERSION;
  subject: 'physics';
  chapterCode: string;
  pedagogicalId: string;
  ncertClass: string;
  grade: number;
  titleEn: string;
  titleShort?: string;
  board?: string;
  bookLabel?: string;
  sortOrder: number;
  cognitiveLoad: 0 | 1 | 2 | 3;
  estimatedMin: number;
  bigIdeaEn: string;
  prerequisiteChapterCodes?: string[];
  deferredTopics?: string[];
  concepts: PhysicsConcept[];
  skills: PhysicsSkill[];
  misconceptions: PhysicsMisconception[];
  formulas: PhysicsFormula[];
  conceptRelations: PhysicsConceptRelation[];
  skillRelations: PhysicsSkillRelation[];
  taggingExamples: PhysicsTaggingExample[];
};

export type PhysicsRepresentationCatalog = {
  schemaVersion: typeof PHYSICS_ONTOLOGY_SCHEMA_VERSION;
  representations: PhysicsRepresentation[];
};
