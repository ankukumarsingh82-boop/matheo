import { OntologyEvidencePolarity } from '@prisma/client';
import {
  buildEvidencePolarityContext,
  polarityForTaggedConcept,
  polarityForTaggedSkill,
} from './ontology-evidence-polarity';

const skills = [
  { skillId: 'S1', conceptId: 'C_MISC' },
  { skillId: 'S2', conceptId: 'C_STR' },
  { skillId: 'S3', conceptId: 'C_OTHER' },
];
const skillMisc = [{ skillId: 'S1', misconceptionId: 'M1' }];
const skillStrength = [{ skillId: 'S2', strengthId: 'ST1' }];

describe('evidence polarity for tagged concepts/skills', () => {
  it('misc-only → refute for misc-linked and other tagged concepts (question negative)', () => {
    const ctx = buildEvidencePolarityContext({
      taggedMisconceptionIds: ['M1'],
      taggedStrengthIds: [],
      errorCodes: [],
      skills,
      skillMisc,
      skillStrength,
    });
    expect(polarityForTaggedConcept('C_MISC', ctx)).toEqual({
      polarity: OntologyEvidencePolarity.refute,
      via: 'via misconception link',
    });
    expect(polarityForTaggedConcept('C_OTHER', ctx).polarity).toBe(
      OntologyEvidencePolarity.refute,
    );
    expect(polarityForTaggedSkill('S1', ctx).polarity).toBe(OntologyEvidencePolarity.refute);
  });

  it('strength-only → support for strength-linked and other tagged concepts', () => {
    const ctx = buildEvidencePolarityContext({
      taggedMisconceptionIds: [],
      taggedStrengthIds: ['ST1'],
      errorCodes: [],
      skills,
      skillMisc,
      skillStrength,
    });
    expect(polarityForTaggedConcept('C_STR', ctx)).toEqual({
      polarity: OntologyEvidencePolarity.support,
      via: 'via strength link',
    });
    expect(polarityForTaggedConcept('C_OTHER', ctx)).toEqual({
      polarity: OntologyEvidencePolarity.support,
      via: 'via strength evidence',
    });
  });

  it('both → refute wins on misc-linked; strength-linked (not misc) supports; other tagged refute', () => {
    const ctx = buildEvidencePolarityContext({
      taggedMisconceptionIds: ['M1'],
      taggedStrengthIds: ['ST1'],
      errorCodes: [],
      skills,
      skillMisc,
      skillStrength,
    });
    expect(polarityForTaggedConcept('C_MISC', ctx).polarity).toBe(
      OntologyEvidencePolarity.refute,
    );
    expect(polarityForTaggedConcept('C_STR', ctx).polarity).toBe(
      OntologyEvidencePolarity.support,
    );
    expect(polarityForTaggedConcept('C_OTHER', ctx).polarity).toBe(
      OntologyEvidencePolarity.refute,
    );
  });

  it('errorCodes without misc/strength → refute unlinked tagged concept', () => {
    const ctx = buildEvidencePolarityContext({
      taggedMisconceptionIds: [],
      taggedStrengthIds: [],
      errorCodes: ['SIGN'],
      skills,
      skillMisc,
      skillStrength,
    });
    expect(polarityForTaggedConcept('C_OTHER', ctx)).toEqual({
      polarity: OntologyEvidencePolarity.refute,
      via: 'via question error evidence',
    });
  });

  it('no misc, no strength, no errors → support tagged correct-work', () => {
    const ctx = buildEvidencePolarityContext({
      taggedMisconceptionIds: [],
      taggedStrengthIds: [],
      errorCodes: [],
      skills,
      skillMisc,
      skillStrength,
    });
    expect(polarityForTaggedConcept('C_OTHER', ctx)).toEqual({
      polarity: OntologyEvidencePolarity.support,
      via: 'via tagged correct-work evidence',
    });
  });
});
