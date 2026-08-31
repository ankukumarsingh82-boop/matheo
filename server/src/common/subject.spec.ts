import {
  assertSubjectForGrade,
  canonicalSubject,
  correctorSubject,
  kbSubject,
  normalizeSubject,
  subjectLabel,
  subjectsForGrade,
} from './subject';

describe('subject helpers', () => {
  it('normalizes maths aliases and known subjects', () => {
    expect(normalizeSubject('Maths')).toBe('math');
    expect(normalizeSubject('Mathematics')).toBe('math');
    expect(normalizeSubject('SCIENCE')).toBe('science');
    expect(normalizeSubject('physics')).toBe('physics');
    expect(normalizeSubject('')).toBeNull();
    expect(normalizeSubject('history')).toBeNull();
  });

  it('labels and KB names follow the stored code', () => {
    expect(subjectLabel('math')).toBe('Mathematics');
    expect(subjectLabel('science')).toBe('Science');
    expect(subjectLabel('physics')).toBe('Physics');
    expect(subjectLabel(null)).toBe('Mathematics');
    expect(kbSubject('maths')).toBe('Mathematics');
    expect(kbSubject('science')).toBe('Science');
    expect(kbSubject('physics')).toBe('Physics');
    expect(canonicalSubject(undefined)).toBe('math');
  });

  it('offers Science through class 10 and Physics from class 11', () => {
    expect(subjectsForGrade('CLASS_10')).toEqual(['math', 'science']);
    expect(subjectsForGrade('CLASS_6')).toEqual(['math', 'science']);
    expect(subjectsForGrade('CLASS_11')).toEqual(['math', 'physics']);
    expect(subjectsForGrade('CLASS_12')).toEqual(['math', 'physics']);
    expect(subjectsForGrade(null)).toEqual(['math']);
  });

  it('maps Science and Physics classes to the Physics corrector pack', () => {
    expect(correctorSubject('physics')).toBe('physics');
    expect(correctorSubject('science')).toBe('physics');
    expect(correctorSubject('SCIENCE')).toBe('physics');
    expect(correctorSubject('math')).toBe('math');
    expect(correctorSubject('Mathematics')).toBe('math');
    expect(correctorSubject(undefined)).toBe('math');
    expect(correctorSubject('history')).toBe('math');
  });

  it('rejects Physics below 11 and Science from 11', () => {
    expect(assertSubjectForGrade('math', 'CLASS_10')).toBe('math');
    expect(assertSubjectForGrade('science', 'CLASS_10')).toBe('science');
    expect(assertSubjectForGrade('physics', 'CLASS_11')).toBe('physics');
    expect(assertSubjectForGrade(undefined, 'CLASS_10')).toBe('math');
    expect(() => assertSubjectForGrade('physics', 'CLASS_10')).toThrow(/Physics is only available/);
    expect(() => assertSubjectForGrade('science', 'CLASS_11')).toThrow(/Science is only available/);
    expect(() => assertSubjectForGrade('history', 'CLASS_10')).toThrow(/Maths, Science, or Physics/);
  });
});
