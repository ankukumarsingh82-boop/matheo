import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertSubjectForGrade,
  canonicalSubject,
  kbSubject,
  normalizeSubject,
  subjectLabel,
  subjectsForGrade,
} from './subject.ts';

describe('subject helpers', () => {
  it('normalizes maths aliases and known subjects', () => {
    assert.equal(normalizeSubject('Maths'), 'math');
    assert.equal(normalizeSubject('Mathematics'), 'math');
    assert.equal(normalizeSubject('SCIENCE'), 'science');
    assert.equal(normalizeSubject('physics'), 'physics');
    assert.equal(normalizeSubject(''), null);
    assert.equal(normalizeSubject('history'), null);
  });

  it('labels and KB names follow the stored code', () => {
    assert.equal(subjectLabel('math'), 'Mathematics');
    assert.equal(subjectLabel('science'), 'Science');
    assert.equal(subjectLabel('physics'), 'Physics');
    assert.equal(subjectLabel(null), 'Mathematics');
    assert.equal(kbSubject('maths'), 'Mathematics');
    assert.equal(kbSubject('science'), 'Science');
    assert.equal(kbSubject('physics'), 'Physics');
    assert.equal(canonicalSubject(undefined), 'math');
  });

  it('offers Science through class 10 and Physics from class 11', () => {
    assert.deepEqual(subjectsForGrade('CLASS_10'), ['math', 'science']);
    assert.deepEqual(subjectsForGrade('CLASS_6'), ['math', 'science']);
    assert.deepEqual(subjectsForGrade('CLASS_11'), ['math', 'physics']);
    assert.deepEqual(subjectsForGrade('CLASS_12'), ['math', 'physics']);
    assert.deepEqual(subjectsForGrade(null), ['math']);
  });

  it('rejects Physics below 11 and Science from 11', () => {
    assert.equal(assertSubjectForGrade('math', 'CLASS_10'), 'math');
    assert.equal(assertSubjectForGrade('science', 'CLASS_10'), 'science');
    assert.equal(assertSubjectForGrade('physics', 'CLASS_11'), 'physics');
    assert.equal(assertSubjectForGrade(undefined, 'CLASS_10'), 'math');
    assert.throws(() => assertSubjectForGrade('physics', 'CLASS_10'), /Physics is only available/);
    assert.throws(() => assertSubjectForGrade('science', 'CLASS_11'), /Science is only available/);
    assert.throws(() => assertSubjectForGrade('history', 'CLASS_10'), /Maths, Science, or Physics/);
  });
});
