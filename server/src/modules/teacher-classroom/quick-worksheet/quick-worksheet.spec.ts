import { expandSectionsToSlots, summarizeSections } from './section-expander';
import { allocateChaptersToSlots } from './chapter-allocator';
import {
  kbQuestionTypesForSection,
  mapSectionTypeToKbType,
  pickTargetDifficulty,
} from './candidate-ranker';
import { buildHardExcludeByKbType, hardExcludeUsedIdsForPool } from './usage-policy';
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
    expect(mapSectionTypeToKbType('case_study')).toBe('case_study');
  });

  it('accepts KB aliases for case study sections', () => {
    expect(kbQuestionTypesForSection('case_study')).toEqual([
      'case_study',
      'case_based',
      'source_based',
      'passage',
    ]);
  });

  it('cycles target difficulty bands', () => {
    expect(pickTargetDifficulty('easy', 0)).toBe('EASY');
    expect(['EASY', 'MEDIUM', 'HARD']).toContain(pickTargetDifficulty('hard', 2));
  });
});

describe('quick-worksheet usage-policy (per-teacher 80% rule)', () => {
  it('hard-excludes used pool ids while under 80%', () => {
    const pool = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']; // 10
    const used = ['a', 'b', 'c']; // 30%
    const excluded = hardExcludeUsedIdsForPool({ poolIds: pool, teacherUsedIds: used });
    expect([...excluded].sort()).toEqual(['a', 'b', 'c']);
  });

  it('allows reuse once teacher has used 80% of the type pool', () => {
    const pool = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const used = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']; // 80%
    const excluded = hardExcludeUsedIdsForPool({ poolIds: pool, teacherUsedIds: used });
    expect(excluded.size).toBe(0);
  });

  it('is scoped per pool (teacher A exclusions do not affect teacher B inputs)', () => {
    const pool = ['q1', 'q2', 'q3', 'q4', 'q5'];
    const teacherA = hardExcludeUsedIdsForPool({
      poolIds: pool,
      teacherUsedIds: ['q1', 'q2'],
    });
    const teacherB = hardExcludeUsedIdsForPool({
      poolIds: pool,
      teacherUsedIds: [],
    });
    expect(teacherA.has('q1')).toBe(true);
    expect(teacherB.size).toBe(0);
  });

  it('builds hard-exclude maps per KB type independently', () => {
    const map = buildHardExcludeByKbType({
      poolIdsByKbType: new Map([
        ['mcq', ['m1', 'm2', 'm3', 'm4', 'm5']],
        ['case_study', ['c1', 'c2', 'c3', 'c4', 'c5']],
      ]),
      teacherUsedIds: ['m1', 'm2', 'c1'],
    });
    expect(map.get('mcq')?.has('m1')).toBe(true);
    expect(map.get('case_study')?.has('c1')).toBe(true);
    expect(map.get('mcq')?.has('c1')).toBe(false);
  });
});
