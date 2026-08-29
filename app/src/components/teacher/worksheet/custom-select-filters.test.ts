import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_CONCEPTS_VALUE,
  chapterSelectLabel,
  conceptOptionStillValid,
  customSelectConceptDisabled,
  customSelectTypeTabsEnabled,
  nextCustomSelectOnChapterChange,
  nextCustomSelectOnClassChange,
} from './custom-select-filters.ts';

describe('custom select cascade filters', () => {
  it('clears chapter and concept when the class changes', () => {
    const next = nextCustomSelectOnClassChange('10', '9', {
      chapter: { id: 'ch-1' },
      conceptCode: 'C0232',
    });
    assert.deepEqual(next, {
      classLevel: '10',
      chapter: null,
      conceptCode: ALL_CONCEPTS_VALUE,
    });
  });

  it('keeps chapter and concept when the same class is selected again', () => {
    const chapter = { id: 'ch-1' };
    const next = nextCustomSelectOnClassChange('9', '9', {
      chapter,
      conceptCode: 'C0232',
    });
    assert.equal(next.chapter, chapter);
    assert.equal(next.conceptCode, 'C0232');
  });

  it('clears concept when the chapter changes', () => {
    const next = nextCustomSelectOnChapterChange({ id: 'ch-2' });
    assert.deepEqual(next, { chapter: { id: 'ch-2' }, conceptCode: ALL_CONCEPTS_VALUE });
  });

  it('lets type tabs work as soon as a chapter is chosen, even without a concept', () => {
    assert.equal(customSelectTypeTabsEnabled(null), false);
    assert.equal(customSelectTypeTabsEnabled({ id: 'ch-1' }), true);
    assert.equal(customSelectConceptDisabled(null), true);
    assert.equal(customSelectConceptDisabled({ id: 'ch-1' }), false);
    assert.equal(conceptOptionStillValid(ALL_CONCEPTS_VALUE, [{ code: 'C0232' }]), true);
    assert.equal(conceptOptionStillValid('C0232', [{ code: 'C0232' }]), true);
    assert.equal(conceptOptionStillValid('C0232', [{ code: 'C0999' }]), false);
  });

  it('labels chapters with the short title, never a raw concept id', () => {
    assert.equal(
      chapterSelectLabel({ chapterNumber: 2, title: 'Polynomials', partLabel: 'Part 1' }),
      '2. Polynomials · Part 1',
    );
  });
});
