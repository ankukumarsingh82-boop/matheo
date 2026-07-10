import {
  buildLearningReflection,
  computeGrowthTrend,
  deriveUnderstandingLevel,
} from './learning-reflection.builder';
import { validateNextOpportunity, validateStrength } from './learning-reflection.copy';

describe('learning-reflection.copy', () => {
  it('rejects intelligence praise in strength validation', () => {
    expect(validateStrength('You must be smart at this')).toContain('attempted the problems');
  });

  it('keeps specific process praise', () => {
    const text = 'You correctly formed equations from word problems and showed clear reasoning.';
    expect(validateStrength(text)).toBe(text);
  });

  it('falls back when next step is vague', () => {
    expect(validateNextOpportunity('Good job')).toContain('Pick one question');
  });
});

describe('learning-reflection.builder', () => {
  it('derives understanding levels from score percent', () => {
    expect(deriveUnderstandingLevel(80)).toBe('strong');
    expect(deriveUnderstandingLevel(60)).toBe('developing');
    expect(deriveUnderstandingLevel(40)).toBe('building');
  });

  it('marks first homework on a topic', () => {
    const growth = computeGrowthTrend(18, 20, null);
    expect(growth.kind).toBe('first');
  });

  it('detects improving trend', () => {
    const growth = computeGrowthTrend(18, 20, {
      marksScored: 15,
      maxMarks: 20,
      assignmentTitle: 'Prior set',
    });
    expect(growth.kind).toBe('improving');
  });

  it('builds reflection payload with fixed quotes', () => {
    const payload = buildLearningReflection({
      assignmentTitle: 'Linear Equations Set 1',
      topic: 'Linear Equations',
      scoreEarned: 18,
      scorePossible: 20,
      gradingSummary: {
        strength: 'You showed clear mathematical reasoning in multi-step problems.',
        nextStep: 'Check calculations before submitting.',
        priorityGap: 'Arithmetic slips in final answers',
      } as never,
      studentStrengthFallback: null,
      priorSubmission: {
        marksScored: 15,
        maxMarks: 20,
        assignmentTitle: 'Prior homework',
      },
      releasedToStudentAt: null,
    });

    expect(payload.understandingLabel).toBe('Strong');
    expect(payload.growth.kind).toBe('improving');
    expect(payload.footerQuote).toContain('where you are today');
    expect(payload.rememberQuote).toContain('not a measure of your intelligence');
  });
});
