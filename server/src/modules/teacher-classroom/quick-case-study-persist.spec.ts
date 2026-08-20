import { resolveQuickCaseStudyPersist } from './quick-case-study-persist';

const parts = [
  { body: 'What are the coordinates of A?', questionNumber: '(i)', marks: 1 },
  { body: 'What are the coordinates of B?', questionNumber: '(ii)', marks: 1 },
];

describe('resolveQuickCaseStudyPersist', () => {
  it('uses case_passage as passage when sub_questions exist', () => {
    const result = resolveQuickCaseStudyPersist({
      questionType: 'case_study',
      body: 'Full body including (i) and (ii)',
      casePassage: 'A coordinate plane is shown.',
      subQuestions: parts,
    });
    expect(result.split).toBe(true);
    expect(result.prompt).toBe('A coordinate plane is shown.');
    expect(result.passage).toBe('A coordinate plane is shown.');
    expect(result.trimmedSubQuestions).toHaveLength(2);
    expect(result.trimmedSubQuestions?.[0].body).toContain('coordinates of A');
  });

  it('falls back to body as passage when case_passage is empty but sub_questions exist', () => {
    const result = resolveQuickCaseStudyPersist({
      questionType: 'case_study',
      body: 'Rohan starts at the origin.',
      casePassage: '   ',
      subQuestions: parts,
    });
    expect(result.split).toBe(true);
    expect(result.prompt).toBe('Rohan starts at the origin.');
    expect(result.passage).toBe('Rohan starts at the origin.');
  });

  it('prints body as one block when there are no sub_questions', () => {
    const result = resolveQuickCaseStudyPersist({
      questionType: 'case_study',
      body: 'Entire case study in one body.',
      casePassage: 'Unused passage',
      subQuestions: null,
    });
    expect(result).toEqual({
      split: false,
      prompt: 'Entire case study in one body.',
    });
  });

  it('does not split MCQ/short/long', () => {
    const result = resolveQuickCaseStudyPersist({
      questionType: 'mcq',
      body: 'Pick an option',
      casePassage: 'not used',
      subQuestions: parts,
    });
    expect(result.split).toBe(false);
    expect(result.prompt).toBe('Pick an option');
    expect(result.passage).toBeUndefined();
  });
});
