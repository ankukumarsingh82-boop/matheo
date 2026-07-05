import { expandSectionsToSlots, summarizeSections } from './section-expander';
import { allocateChaptersToSlots } from './chapter-allocator';
import { mapSectionTypeToKbType, pickTargetDifficulty } from './candidate-ranker';
import type { WorksheetSectionSpec } from './types';

describe('quick-worksheet section-expander', () => {
  it('flattens sections into slots', () => {
    const sections: WorksheetSectionSpec[] = [
      { id: 'a', label: 'Section A', questionType: 'mcq', questionCount: 2, marksPerQuestion: 1 },
      { id: 'b', label: 'Section B', questionType: 'short', questionCount: 1, marksPerQuestion: 2 },
    ];
    const slots = expandSectionsToSlots({
      documentId: 'doc-1',
      classLevel: '8',
      subject: 'Mathematics',
      chapterNumbers: [1, 2],
      chapterSelections: [
        { documentId: 'doc-1', chapterNumber: 1 },
        { documentId: 'doc-1', chapterNumber: 2 },
      ],
      difficulty: 'medium',
      sections,
    });
    expect(slots).toHaveLength(3);
    expect(summarizeSections(sections)).toEqual({ sectionCount: 2, itemCount: 3, totalPoints: 4 });
  });
});

describe('quick-worksheet chapter-allocator', () => {
  it('distributes slots across chapters by weight', () => {
    const slots = expandSectionsToSlots({
      documentId: 'doc-1',
      classLevel: '8',
      subject: 'Mathematics',
      chapterNumbers: [1, 2],
      chapterSelections: [
        { documentId: 'doc-1', chapterNumber: 1 },
        { documentId: 'doc-2', chapterNumber: 2 },
      ],
      difficulty: 'medium',
      sections: [{ id: 'a', label: 'A', questionType: 'mcq', questionCount: 4, marksPerQuestion: 1 }],
    });
    const allocated = allocateChaptersToSlots(
      slots,
      [
        { documentId: 'doc-1', chapterNumber: 1 },
        { documentId: 'doc-2', chapterNumber: 2 },
      ],
      [
        { documentId: 'doc-1', chapterNumber: 1, concept: 'algebra', questionType: 'mcq', count: 10 },
        { documentId: 'doc-2', chapterNumber: 2, concept: 'geometry', questionType: 'mcq', count: 2 },
      ],
    );
    const chapter1 = allocated.filter(
      (slot) => slot.documentId === 'doc-1' && slot.chapterNumber === 1,
    ).length;
    expect(chapter1).toBeGreaterThan(
      allocated.filter((slot) => slot.documentId === 'doc-2' && slot.chapterNumber === 2).length,
    );
  });
});

describe('quick-worksheet candidate-ranker', () => {
  it('maps section types to KB question types', () => {
    expect(mapSectionTypeToKbType('mcq')).toBe('mcq');
    expect(mapSectionTypeToKbType('very_short')).toBe('short_answer');
    expect(mapSectionTypeToKbType('long')).toBe('long_answer');
  });

  it('cycles target difficulty bands', () => {
    expect(pickTargetDifficulty('easy', 0)).toBe('EASY');
    expect(['EASY', 'MEDIUM', 'HARD']).toContain(pickTargetDifficulty('hard', 2));
  });
});
