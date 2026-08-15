import { OntologyEvidencePolarity } from '@prisma/client';

export type EvidenceGraphSkill = { skillId: string; conceptId: string };
export type EvidenceGraphSkillMisc = { skillId: string; misconceptionId: string };
export type EvidenceGraphSkillStrength = { skillId: string; strengthId: string };

export type EvidencePolarityInput = {
  taggedMisconceptionIds: string[];
  taggedStrengthIds: string[];
  errorCodes: string[];
  skills: EvidenceGraphSkill[];
  skillMisc: EvidenceGraphSkillMisc[];
  skillStrength: EvidenceGraphSkillStrength[];
};

export type EvidencePolarityDecision = {
  polarity: OntologyEvidencePolarity;
  /** Short reason for delta description / audit. */
  via: string;
};

function skillIdsForMisconceptions(
  miscIds: Set<string>,
  skillMisc: EvidenceGraphSkillMisc[],
): Set<string> {
  const out = new Set<string>();
  for (const edge of skillMisc) {
    if (miscIds.has(edge.misconceptionId)) out.add(edge.skillId);
  }
  return out;
}

function skillIdsForStrengths(
  strengthIds: Set<string>,
  skillStrength: EvidenceGraphSkillStrength[],
): Set<string> {
  const out = new Set<string>();
  for (const edge of skillStrength) {
    if (strengthIds.has(edge.strengthId)) out.add(edge.skillId);
  }
  return out;
}

function conceptIdsForSkills(
  skillIds: Set<string>,
  skills: EvidenceGraphSkill[],
): Set<string> {
  const out = new Set<string>();
  for (const s of skills) {
    if (skillIds.has(s.skillId)) out.add(s.conceptId);
  }
  return out;
}

export function buildEvidencePolarityContext(input: EvidencePolarityInput) {
  const miscIds = new Set(input.taggedMisconceptionIds);
  const strengthIds = new Set(input.taggedStrengthIds);
  const miscSkills = skillIdsForMisconceptions(miscIds, input.skillMisc);
  const strengthSkills = skillIdsForStrengths(strengthIds, input.skillStrength);
  const miscConcepts = conceptIdsForSkills(miscSkills, input.skills);
  const strengthConcepts = conceptIdsForSkills(strengthSkills, input.skills);
  const questionHasNegative =
    miscIds.size > 0 || (input.errorCodes?.length ?? 0) > 0;
  const questionHasStrength = strengthIds.size > 0;

  return {
    miscIds,
    strengthIds,
    miscSkills,
    strengthSkills,
    miscConcepts,
    strengthConcepts,
    questionHasNegative,
    questionHasStrength,
  };
}

export type EvidencePolarityContext = ReturnType<typeof buildEvidencePolarityContext>;

/**
 * Polarity for an LLM/heuristic-tagged concept.
 * Graph links preferred; else question-level strength/misc/error evidence.
 * Never skips — every tagged concept gets support or refute.
 */
export function polarityForTaggedConcept(
  conceptId: string,
  ctx: EvidencePolarityContext,
): EvidencePolarityDecision {
  if (ctx.miscConcepts.has(conceptId)) {
    return { polarity: OntologyEvidencePolarity.refute, via: 'via misconception link' };
  }
  if (ctx.strengthConcepts.has(conceptId)) {
    return { polarity: OntologyEvidencePolarity.support, via: 'via strength link' };
  }
  if (ctx.questionHasNegative) {
    return {
      polarity: OntologyEvidencePolarity.refute,
      via: ctx.miscIds.size > 0 ? 'via question misconception evidence' : 'via question error evidence',
    };
  }
  if (ctx.questionHasStrength) {
    return { polarity: OntologyEvidencePolarity.support, via: 'via strength evidence' };
  }
  return { polarity: OntologyEvidencePolarity.support, via: 'via tagged correct-work evidence' };
}

export function polarityForTaggedSkill(
  skillId: string,
  ctx: EvidencePolarityContext,
): EvidencePolarityDecision {
  if (ctx.miscSkills.has(skillId)) {
    return { polarity: OntologyEvidencePolarity.refute, via: 'via misconception link' };
  }
  if (ctx.strengthSkills.has(skillId)) {
    return { polarity: OntologyEvidencePolarity.support, via: 'via strength link' };
  }
  if (ctx.questionHasNegative) {
    return {
      polarity: OntologyEvidencePolarity.refute,
      via: ctx.miscIds.size > 0 ? 'via question misconception evidence' : 'via question error evidence',
    };
  }
  if (ctx.questionHasStrength) {
    return { polarity: OntologyEvidencePolarity.support, via: 'via strength evidence' };
  }
  return { polarity: OntologyEvidencePolarity.support, via: 'via tagged correct-work evidence' };
}

export function polaritySign(polarity: OntologyEvidencePolarity): 1 | -1 {
  return polarity === OntologyEvidencePolarity.support ? 1 : -1;
}
