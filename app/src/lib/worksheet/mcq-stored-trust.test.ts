import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ASSERTION_REASON_OPTIONS } from './mcq-body-parser.ts';
import { resolveLoadedMcqContent } from './mcq-stored-trust.ts';

const AR_ORIGINAL =
  'Assertion (A) : The impurities in p-type Si are not pentavalent atoms. Reason (R) : The hole density in valance band in p-type semiconductor is almost equal to the acceptor density.';
const AR_FIXED =
  'Assertion (A) : The impurities in p-type Si are not pentavalent atoms. Reason (R) : The hole density in valence band in p-type semiconductor is almost equal to the acceptor density.';

const CUSTOM_AR_OPTIONS = [
  { key: 'A', text: 'Custom A wording' },
  { key: 'B', text: 'Custom B wording' },
  { key: 'C', text: 'Custom C wording' },
  { key: 'D', text: 'Custom D wording' },
];

const REPAIRED_QQUAD_OPTIONS = [
  { key: 'A', text: '-x < -7' },
  { key: 'B', text: '-x \\le -7' },
  { key: 'C', text: '-x > -7' },
  { key: 'D', text: '-x \\ge -7' },
];

describe('resolveLoadedMcqContent', () => {
  it('keeps a saved assertion-reason stem and custom options instead of the canned rubric', () => {
    const loaded = resolveLoadedMcqContent({
      body: AR_FIXED,
      storedOptions: CUSTOM_AR_OPTIONS,
      questionType: 'mcq',
    });
    assert.match(loaded.body, /valence band/);
    assert.doesNotMatch(loaded.body, /valance band/);
    assert.deepEqual(loaded.options, CUSTOM_AR_OPTIONS);
  });

  it('falls back to canned A/R options only when stored options are missing', () => {
    const loaded = resolveLoadedMcqContent({
      body: AR_ORIGINAL,
      storedOptions: [],
      questionType: 'mcq',
    });
    assert.equal(loaded.options?.[0]?.text, ASSERTION_REASON_OPTIONS[0].text);
    assert.match(loaded.body, /valance band/);
  });

  it('keeps Correct Print MCQ options when the stem still contains qquad remnants', () => {
    const prompt =
      'If $x < 7$, then a) old-a \\qquad b) old-b \\qquad c) old-c \\qquad d) old-d';
    const loaded = resolveLoadedMcqContent({
      body: prompt,
      storedOptions: REPAIRED_QQUAD_OPTIONS,
      questionType: 'mcq',
    });
    assert.deepEqual(loaded.options, REPAIRED_QQUAD_OPTIONS);
    assert.doesNotMatch(loaded.body, /old-a/);
  });

  it('does not split a long-answer (a)/(b) body into MCQ choices', () => {
    const body = `(a) Derive the expression for the magnetic field near the centre of a long solenoid carrying current I.
(b) A charged particle moving with velocity v enters a region of uniform magnetic field B. Would the particle gain any energy? Explain.`;
    const loaded = resolveLoadedMcqContent({
      body,
      storedOptions: [],
      questionType: 'long_answer',
    });
    assert.equal(loaded.questionType, 'long_answer');
    assert.equal(loaded.options, undefined);
    assert.match(loaded.body, /Derive the expression/);
    assert.match(loaded.body, /Would the particle gain/);
  });
});
