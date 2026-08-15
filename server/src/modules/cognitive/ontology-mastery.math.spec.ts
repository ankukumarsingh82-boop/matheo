import {
  applyMasteryDelta,
  masteryStep,
  misconceptionActivationStep,
  normalizeBloom,
  normalizeDifficulty,
  overlapScore,
  tokenize,
} from './ontology-mastery.math';

describe('ontology-mastery.math', () => {
  it('weights hard analyze failures more than easy remember', () => {
    const hard = Math.abs(
      masteryStep({
        polarity: -1,
        confidence: 0.9,
        difficulty: 'hard',
        bloomLevel: 'analyze',
      }),
    );
    const easy = Math.abs(
      masteryStep({
        polarity: -1,
        confidence: 0.9,
        difficulty: 'easy',
        bloomLevel: 'remember',
      }),
    );
    expect(hard).toBeGreaterThan(easy);
  });

  it('clamps mastery updates to 0–1', () => {
    expect(applyMasteryDelta(0.95, 0.2)).toBe(1);
    expect(applyMasteryDelta(0.05, -0.2)).toBe(0);
  });

  it('normalizes difficulty and bloom', () => {
    expect(normalizeDifficulty('HARD')).toBe('hard');
    expect(normalizeBloom('Analyze')).toBe('analyze');
    expect(normalizeBloom('application')).toBe('apply');
  });

  it('raises misconception activation on error polarity path', () => {
    expect(misconceptionActivationStep({ polarity: -1, confidence: 1 })).toBeGreaterThan(0);
  });

  it('scores token overlap', () => {
    const q = tokenize('collatz parity even odd rule');
    expect(overlapScore(q, 'Apply Collatz parity rules for even and odd')).toBeGreaterThan(0.2);
  });
});
