import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveCaseStudyStem } from './case-study-display.ts';

describe('resolveCaseStudyStem', () => {
  it('uses the passage and hides the body when a passage exists', () => {
    const result = resolveCaseStudyStem(
      'A school organized a Fun Fair.',
      'A school organized a Fun Fair. (i) Find n(P).',
    );
    assert.equal(result.stem, 'A school organized a Fun Fair.');
    assert.equal(result.hideBody, true);
  });

  it('falls back to the body when the passage is empty or whitespace', () => {
    const empty = resolveCaseStudyStem('', 'Rohan starts at the origin.');
    assert.equal(empty.stem, 'Rohan starts at the origin.');
    assert.equal(empty.hideBody, false);

    const blank = resolveCaseStudyStem('   ', 'Stem from body only.');
    assert.equal(blank.stem, 'Stem from body only.');
    assert.equal(blank.hideBody, false);

    const missing = resolveCaseStudyStem(null, 'Body only.');
    assert.equal(missing.stem, 'Body only.');
    assert.equal(missing.hideBody, false);
  });
});
