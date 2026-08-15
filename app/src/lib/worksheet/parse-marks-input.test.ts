import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commitMarksInput, isPersistedQuestionId, parseMarksInput } from './parse-marks-input.ts';

describe('parseMarksInput', () => {
  it('does not commit an in-progress decimal like 1.', () => {
    assert.equal(parseMarksInput('1.'), null);
    assert.equal(parseMarksInput('.'), null);
    assert.equal(parseMarksInput(''), null);
  });

  it('parses complete marks including 0 and 1.5', () => {
    assert.equal(parseMarksInput('0'), 0);
    assert.equal(parseMarksInput('1'), 1);
    assert.equal(parseMarksInput('1.5'), 1.5);
  });
});

describe('commitMarksInput', () => {
  it('commits 1. on blur as 1 and keeps 1.5', () => {
    assert.equal(commitMarksInput('1.', 4), 1);
    assert.equal(commitMarksInput('1.5', 1), 1.5);
    assert.equal(commitMarksInput('', 4), 4);
  });
});

describe('isPersistedQuestionId', () => {
  it('accepts worksheet UUIDs and rejects client placeholders', () => {
    assert.equal(isPersistedQuestionId('2c1b0a9d-8e7f-4a3b-9c0d-1e2f3a4b5c6d'), true);
    assert.equal(isPersistedQuestionId('q-0'), false);
  });
});
