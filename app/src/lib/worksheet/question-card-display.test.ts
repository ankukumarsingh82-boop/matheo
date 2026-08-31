import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ASSERTION_REASON_OPTIONS } from './mcq-body-parser.ts';
import { resolveQuestionCardDisplay } from './question-card-display.ts';
import {
  displayQuestionContent,
  type WorksheetQuestionItem,
  type WorksheetQuestionSnapshot,
} from './worksheet-document.ts';

const AR_BODY =
  'Assertion (A) : The impurities in p-type Si are not pentavalent atoms. Reason (R) : The hole density in valance band in p-type semiconductor is almost equal to the acceptor density.';
const AR_FIXED =
  'Assertion (A) : The impurities in p-type Si are not pentavalent atoms. Reason (R) : The hole density in valence band in p-type semiconductor is almost equal to the acceptor density.';

const CUSTOM_OPTIONS = [
  { key: 'A', text: 'Custom A wording' },
  { key: 'B', text: 'Custom B wording' },
  { key: 'C', text: 'Custom C wording' },
  { key: 'D', text: 'Custom D wording' },
];

function snapshot(overrides: Partial<WorksheetQuestionSnapshot> = {}): WorksheetQuestionSnapshot {
  return {
    id: 'q13',
    source: 'kb',
    body: AR_BODY,
    questionType: 'mcq',
    options: ASSERTION_REASON_OPTIONS.map((option) => ({ ...option })),
    marks: 5,
    meta: {},
    ...overrides,
  };
}

function item(overrides: Partial<WorksheetQuestionItem> = {}): WorksheetQuestionItem {
  const original = snapshot();
  return {
    id: 'q13',
    source: 'kb',
    originalContent: original,
    marks: 5,
    order: 0,
    ...overrides,
  };
}

describe('resolveQuestionCardDisplay', () => {
  it('keeps teacher-edited options while editing an assertion-reason question', () => {
    const display = resolveQuestionCardDisplay({
      body: AR_BODY,
      options: CUSTOM_OPTIONS,
      isEditing: true,
      hasEditedContent: true,
    });
    assert.equal(display.displayBody, AR_BODY);
    assert.deepEqual(display.displayOptions, CUSTOM_OPTIONS);
  });

  it('does not snap option edits back to the canned A/R rubric', () => {
    const patched = {
      ...snapshot(),
      options: CUSTOM_OPTIONS,
    };
    const display = resolveQuestionCardDisplay({
      body: patched.body,
      options: patched.options,
      isEditing: true,
      hasEditedContent: true,
    });
    assert.equal(display.displayOptions?.[0]?.text, 'Custom A wording');
    assert.notEqual(
      display.displayOptions?.[0]?.text,
      ASSERTION_REASON_OPTIONS[0].text,
    );
  });

  it('shows the accepted AI stem and options instead of re-deriving canned A/R choices', () => {
    const suggested = snapshot({
      body: AR_FIXED,
      options: CUSTOM_OPTIONS,
    });
    const question = item({ editedContent: suggested });
    const content = displayQuestionContent(question);
    const display = resolveQuestionCardDisplay({
      body: content.body,
      options: content.options,
      isEditing: false,
      hasEditedContent: true,
    });
    assert.match(display.displayBody, /valence band/);
    assert.doesNotMatch(display.displayBody, /valance band/);
    assert.equal(display.displayOptions?.[0]?.text, 'Custom A wording');
  });
});
