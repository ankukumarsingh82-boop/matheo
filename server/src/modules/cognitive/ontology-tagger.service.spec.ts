import { OntologyTaggerService } from './ontology-tagger.service';
import type { OntologyPool } from './ontology-catalog.service';

function makePool(): OntologyPool {
  return {
    chapterCode: 'C6-CH03-NUMBER-PLAY',
    poolScope: 'chapter',
    resolveStatus: 'ok',
    concepts: [
      {
        conceptId: 'C0263',
        conceptCode: 'CON_C6PLAY_ALG',
        conceptName: 'Algorithmic Number Play',
        description: 'Palindromes reverse-and-add Kaprekar Collatz',
        importanceWeight: 0.3,
        aliases: 'kaprekar|collatz',
      },
    ],
    skills: [
      {
        skillId: 'S1700',
        skillCode: 'SKL_C6PLAY_COL',
        skillName: 'Apply Collatz parity rules',
        conceptId: 'C0263',
        learningOutcomeText: 'Choose divide by 2 or 3n+1 by even odd',
      },
    ],
    misconceptions: [
      {
        misconceptionId: 'M1017',
        misconceptionCode: 'COLLATZ_PARITY_RULE_ERROR',
        label: 'Collatz parity-rule error',
        description: 'Applies even rule to odd numbers',
        mapsToErrorCode: 'CON',
        aliases: 'COL001',
        embeddingText: 'Collatz even divide odd 3n+1',
      },
      {
        misconceptionId: 'M0103',
        misconceptionCode: 'SIGN_ERROR',
        label: 'Sign error',
        description: 'Sign handling mistake',
        mapsToErrorCode: 'SIGN',
        aliases: null,
        embeddingText: 'sign error',
      },
      {
        misconceptionId: 'M0494',
        misconceptionCode: 'PROBLEM_INTERPRETATION',
        label: 'Problem interpretation',
        description: 'Misreads the problem statement',
        mapsToErrorCode: 'INTERP',
        aliases: null,
        embeddingText: 'problem interpretation log sign',
      },
    ],
    strengths: [],
    skillMisc: [{ skillId: 'S1700', misconceptionId: 'M1017' }],
    skillStrength: [],
  };
}

describe('OntologyTaggerService heuristic', () => {
  const llm = { isReady: () => false, generate: jest.fn() };
  const tagger = new OntologyTaggerService(llm as never);

  it('maps SIGN error code to misconception and finds related concept via overlap', async () => {
    const tag = await tagger.tag({
      questionPrompt: 'Run the Collatz process starting at 7',
      studentWork: '7 is odd so I halved it',
      markingSummary: 'Applied even rule to odd number',
      performanceRatio: 0.3,
      errorCodes: ['SIGN'],
      seoSummary: 'misconception.error_code=SIGN; reasoning.procedure_strategy=incorrect',
      pool: makePool(),
    });
    expect(tag.unknown).toBe(false);
    expect(tag.misconceptions.some((m) => m.misconceptionId === 'M0103')).toBe(true);
    expect(tag.concepts.length + tag.skills.length).toBeGreaterThan(0);
  });

  it('does not apply token-overlap misc when error codes are present', async () => {
    const pool = makePool();
    // Remove SIGN-aligned row so only overlap could have matched M0494 historically
    pool.misconceptions = pool.misconceptions.filter((m) => m.misconceptionId !== 'M0103');
    const tag = await tagger.tag({
      questionPrompt: 'log(a+bx) expansion with sign words',
      studentWork: 'wrote log(a-bx)',
      markingSummary: 'sign slip in argument',
      performanceRatio: 0.4,
      errorCodes: ['SIGN'],
      seoSummary: 'misconception.error_code=SIGN problem interpretation log',
      pool,
    });
    expect(tag.misconceptions).toEqual([]);
    expect(tag.miscUnknown).toBe(true);
    expect(tag.reasonCode).toBe('UNKNOWN_MISC_NO_EXACT_MATCH');
    expect(tag.confidence).toBeLessThan(0.55);
  });

  it('returns UNKNOWN when pool is empty', async () => {
    const tag = await tagger.tag({
      questionPrompt: 'Anything',
      markingSummary: '',
      performanceRatio: 0.5,
      errorCodes: [],
      seoSummary: '',
      pool: {
        chapterCode: null,
        poolScope: 'empty',
        resolveStatus: 'unresolved',
        concepts: [],
        skills: [],
        misconceptions: [],
        strengths: [],
        skillMisc: [],
        skillStrength: [],
      },
    });
    expect(tag.unknown).toBe(true);
    expect(tag.reasonCode).toBe('UNKNOWN_EMPTY_POOL');
  });
});

describe('OntologyTaggerService LLM exact-misc gate', () => {
  function llmTagger(payload: Record<string, unknown>) {
    const llm = {
      isReady: () => true,
      generate: jest.fn().mockResolvedValue({ text: JSON.stringify(payload) }),
    };
    return new OntologyTaggerService(llm as never);
  }

  const baseInput = {
    questionPrompt: 'Find integral of 1/(a+bx)',
    studentWork: 'wrote log(a-bx)',
    markingSummary: 'Sign error in argument',
    performanceRatio: 0.4,
    errorCodes: ['SIGN'],
    seoSummary: 'misconception.error_code=SIGN',
    pool: makePool(),
  };

  it('clears closest wrong misc M0494 under SIGN → UNKNOWN review path', async () => {
    const tagger = llmTagger({
      difficulty: 'medium',
      bloomLevel: 'apply',
      concepts: [{ id: 'C0263', weight: 0.7 }],
      skills: [{ id: 'S1700', weight: 0.6 }],
      misconceptions: [{ id: 'M0494', weight: 0.7 }],
      misconceptionExact: true,
      strengths: [],
      confidence: 0.7,
      unknown: false,
      rationale: 'closest interpretation',
    });
    const tag = await tagger.tag(baseInput);
    expect(tag.misconceptions).toEqual([]);
    expect(tag.miscUnknown).toBe(true);
    expect(tag.rejectedMisconceptionIds).toContain('M0494');
    expect(tag.reasonCode).toBe('UNKNOWN_MISC_NO_EXACT_MATCH');
    expect(tag.confidence).toBeLessThan(0.55);
    expect(tag.concepts.some((c) => c.conceptId === 'C0263')).toBe(true);
  });

  it('keeps exact SIGN misc M0103 when misconceptionExact', async () => {
    const tagger = llmTagger({
      difficulty: 'medium',
      bloomLevel: 'apply',
      concepts: [{ id: 'C0263', weight: 0.7 }],
      skills: [{ id: 'S1700', weight: 0.6 }],
      misconceptions: [{ id: 'M0103', weight: 0.8 }],
      misconceptionExact: true,
      strengths: [],
      confidence: 0.8,
      unknown: false,
      rationale: 'exact sign error',
    });
    const tag = await tagger.tag(baseInput);
    expect(tag.misconceptions.map((m) => m.misconceptionId)).toEqual(['M0103']);
    expect(tag.miscUnknown).toBeFalsy();
    expect(tag.confidence).toBeGreaterThanOrEqual(0.55);
    expect(tag.reasonCode).toBe('LLM_CLOSED_SET');
  });

  it('clears misc when misconceptionExact is false → review', async () => {
    const tagger = llmTagger({
      difficulty: 'medium',
      bloomLevel: 'apply',
      concepts: [{ id: 'C0263', weight: 0.7 }],
      skills: [],
      misconceptions: [{ id: 'M0103', weight: 0.8 }],
      misconceptionExact: false,
      strengths: [],
      confidence: 0.75,
      unknown: false,
      rationale: 'not sure',
    });
    const tag = await tagger.tag(baseInput);
    expect(tag.misconceptions).toEqual([]);
    expect(tag.miscUnknown).toBe(true);
    expect(tag.confidence).toBeLessThan(0.55);
  });
});
