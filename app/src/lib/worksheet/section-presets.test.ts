import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_PHYSICS_QUICK_SECTIONS,
  DEFAULT_QUICK_SECTIONS,
  defaultQuickSectionsForSubject,
  summarizeQuickSections,
} from './section-presets.ts';

describe('defaultQuickSectionsForSubject', () => {
  it('keeps the maths 23-item paper for Mathematics', () => {
    const sections = defaultQuickSectionsForSubject('Mathematics');
    assert.equal(sections.length, DEFAULT_QUICK_SECTIONS.length);
    assert.deepEqual(summarizeQuickSections(sections), { sectionCount: 5, itemCount: 23, totalPoints: 40 });
  });

  it('uses the lighter 18-item paper for Science and Physics', () => {
    for (const subject of ['Science', 'physics']) {
      const sections = defaultQuickSectionsForSubject(subject);
      assert.equal(sections.length, DEFAULT_PHYSICS_QUICK_SECTIONS.length);
      assert.deepEqual(summarizeQuickSections(sections), { sectionCount: 4, itemCount: 18, totalPoints: 30 });
      assert.equal(sections.some((section) => section.questionType === 'case_study'), false);
    }
  });
});
