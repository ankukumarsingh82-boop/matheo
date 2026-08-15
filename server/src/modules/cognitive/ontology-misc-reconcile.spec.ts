import {
  heuristicExactMisconceptions,
  pinErrorAlignedMisconceptions,
  reconcileExactMisconceptions,
} from './ontology-misc-reconcile';
import type { OntologyPool } from './ontology-catalog.service';

function makePool(): OntologyPool {
  return {
    chapterCode: 'TEST',
    poolScope: 'chapter',
    resolveStatus: 'ok',
    concepts: [],
    skills: [],
    misconceptions: [
      {
        misconceptionId: 'M0494',
        misconceptionCode: 'PROBLEM_INTERPRETATION',
        label: 'Problem interpretation',
        description: 'Misreads the problem',
        mapsToErrorCode: 'INTERP',
        aliases: null,
        embeddingText: 'problem interpretation sign log',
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
        misconceptionId: 'M0999',
        misconceptionCode: 'UNRELATED',
        label: 'Unrelated junk with sign words',
        description: 'noise',
        mapsToErrorCode: null,
        aliases: null,
        embeddingText: 'sign algebra log problem interpretation',
      },
    ],
    strengths: [],
    skillMisc: [],
    skillStrength: [],
  };
}

describe('reconcileExactMisconceptions', () => {
  const pool = makePool();

  it('clears closest wrong misc that fails error-code gate even if misconceptionExact', () => {
    const result = reconcileExactMisconceptions({
      misconceptions: [{ misconceptionId: 'M0494', weight: 0.7 }],
      misconceptionExact: true,
      errorCodes: ['SIGN'],
      pool,
      studentErred: true,
    });
    expect(result.misconceptions).toEqual([]);
    expect(result.miscUnknown).toBe(true);
    expect(result.reasonCode).toBe('UNKNOWN_MISC_NO_EXACT_MATCH');
    expect(result.rejectedIds).toContain('M0494');
  });

  it('keeps exact SIGN misc when LLM asserts exact fit', () => {
    const result = reconcileExactMisconceptions({
      misconceptions: [{ misconceptionId: 'M0103', weight: 0.8 }],
      misconceptionExact: true,
      errorCodes: ['SIGN'],
      pool,
      studentErred: true,
    });
    expect(result.misconceptions.map((m) => m.misconceptionId)).toEqual(['M0103']);
    expect(result.miscUnknown).toBe(false);
  });

  it('clears misc when misconceptionExact is false', () => {
    const result = reconcileExactMisconceptions({
      misconceptions: [{ misconceptionId: 'M0103', weight: 0.8 }],
      misconceptionExact: false,
      errorCodes: ['SIGN'],
      pool,
      studentErred: true,
    });
    expect(result.misconceptions).toEqual([]);
    expect(result.miscUnknown).toBe(true);
    expect(result.rejectedIds).toContain('M0103');
  });

  it('clears misc when misconceptionExact omitted', () => {
    const result = reconcileExactMisconceptions({
      misconceptions: [{ misconceptionId: 'M0103', weight: 0.8 }],
      misconceptionExact: undefined,
      errorCodes: ['SIGN'],
      pool,
      studentErred: true,
    });
    expect(result.misconceptions).toEqual([]);
    expect(result.miscUnknown).toBe(true);
  });
});

describe('pinErrorAlignedMisconceptions', () => {
  it('puts SIGN-family miscs first', () => {
    const pinned = pinErrorAlignedMisconceptions(makePool(), ['SIGN'], 40);
    expect(pinned[0].misconceptionId).toBe('M0103');
  });

  it('prefers skill-linked error-family miscs before other aligned rows', () => {
    const pool = makePool();
    // M0494 is INTERP; give it SIGN maps so it is error-aligned but not skill-linked
    pool.misconceptions[0] = {
      ...pool.misconceptions[0],
      mapsToErrorCode: 'SIGN',
    };
    // Only M0103 is skill-linked for SIGN family
    pool.skillMisc = [{ skillId: 'S1700', misconceptionId: 'M0103' }];
    const pinned = pinErrorAlignedMisconceptions(pool, ['SIGN'], 40);
    expect(pinned[0].misconceptionId).toBe('M0103');
  });
});

describe('heuristicExactMisconceptions', () => {
  it('returns only code-aligned miscs — no token-overlap junk', () => {
    const hits = heuristicExactMisconceptions(makePool(), ['SIGN']);
    expect(hits.map((h) => h.misconceptionId)).toEqual(['M0103']);
  });

  it('returns empty when no error codes (overlap disabled)', () => {
    expect(heuristicExactMisconceptions(makePool(), [])).toEqual([]);
  });
});
