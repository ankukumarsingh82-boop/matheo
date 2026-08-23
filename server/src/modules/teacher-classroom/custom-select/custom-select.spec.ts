import { WorksheetQuestionKind } from '@prisma/client';
import type { KbQuestionRow } from '../../kb/kb.types';
import {
  classifyKbRowToSectionType,
  rankBrowseCandidates,
} from '../quick-worksheet/candidate-ranker';
import {
  buildCustomSelectWorksheet,
  CUSTOM_SELECT_MARKS_DEFAULTS,
  mapCustomSelectQuestionKind,
  resolveCustomSelectMarks,
} from './custom-select';

function row(overrides: Partial<KbQuestionRow> & Pick<KbQuestionRow, 'id' | 'questionType'>): KbQuestionRow {
  return {
    documentId: 'doc-1',
    chapterNumber: 1,
    difficulty: 'MEDIUM',
    bloomLevel: 'APPLY',
    primaryConcept: 'algebra',
    reasoningGraph: null,
    duplicateCluster: null,
    qualityScore: 0.5,
    marks: null,
    expectedTimeSec: null,
    body: overrides.id,
    answer: 'A',
    options: overrides.questionType === 'mcq' ? ['A', 'B'] : null,
    subQuestions: null,
    concepts: [],
    confidence: 0.5,
    ...overrides,
  };
}

describe('custom-select classification', () => {
  it('splits short_answer by difficulty', () => {
    expect(classifyKbRowToSectionType(row({ id: 'vsa', questionType: 'short_answer', difficulty: 'EASY' }))).toBe('very_short');
    expect(classifyKbRowToSectionType(row({ id: 'sa', questionType: 'short_answer', difficulty: 'MEDIUM' }))).toBe('short');
    expect(classifyKbRowToSectionType(row({ id: 'sa-null', questionType: 'short_answer', difficulty: null }))).toBe('short');
  });

  it('drops MCQ rows without options', () => {
    expect(classifyKbRowToSectionType(row({ id: 'mcq-empty', questionType: 'mcq', options: [] }))).toBeNull();
    expect(classifyKbRowToSectionType(row({ id: 'mcq-ok', questionType: 'mcq', options: ['A'] }))).toBe('mcq');
  });

  it('maps case-study aliases and long answers', () => {
    expect(classifyKbRowToSectionType(row({ id: 'cs', questionType: 'case_based' }))).toBe('case_study');
    expect(classifyKbRowToSectionType(row({ id: 'la', questionType: 'long_answer' }))).toBe('long');
  });
});

describe('custom-select browse ranking', () => {
  it('prefers quality, then medium difficulty, then unused, then bloom', () => {
    const used = new Set(['used']);
    const ranked = rankBrowseCandidates(
      [
        row({ id: 'used', questionType: 'mcq', qualityScore: 0.9, difficulty: 'MEDIUM', bloomLevel: 'REMEMBER' }),
        row({ id: 'hard', questionType: 'mcq', qualityScore: 0.9, difficulty: 'HARD', bloomLevel: 'REMEMBER' }),
        row({ id: 'medium-apply', questionType: 'mcq', qualityScore: 0.9, difficulty: 'MEDIUM', bloomLevel: 'APPLY' }),
        row({ id: 'medium-remember', questionType: 'mcq', qualityScore: 0.9, difficulty: 'MEDIUM', bloomLevel: 'REMEMBER' }),
        row({ id: 'low', questionType: 'mcq', qualityScore: 0.1, difficulty: 'MEDIUM', bloomLevel: 'REMEMBER' }),
      ],
      used,
    );
    expect(ranked.map((item) => item.id)).toEqual([
      'medium-remember',
      'medium-apply',
      'hard',
      'used',
      'low',
    ]);
  });
});

describe('custom-select draft builder', () => {
  it('groups in section order and applies custom marks defaults', () => {
    const marks = resolveCustomSelectMarks();
    expect(marks).toEqual(CUSTOM_SELECT_MARKS_DEFAULTS);
    const planned = buildCustomSelectWorksheet({
      title: 'Chapter 1',
      marksByType: marks,
      orderedIds: ['sa-1', 'mcq-1', 'la-1', 'mcq-2'],
      rowsById: new Map([
        ['mcq-1', row({ id: 'mcq-1', questionType: 'mcq' })],
        ['sa-1', row({ id: 'sa-1', questionType: 'short_answer', difficulty: 'HARD' })],
        ['la-1', row({ id: 'la-1', questionType: 'long_answer' })],
        ['mcq-2', row({ id: 'mcq-2', questionType: 'mcq' })],
      ]),
    });
    expect(planned.sections.map((section) => section.questionType)).toEqual(['mcq', 'short', 'long']);
    expect(planned.sections[0].questions.map((question) => question.kbQuestionId)).toEqual(['mcq-1', 'mcq-2']);
    expect(planned.sections[0].marksPerQuestion).toBe(1);
    expect(planned.sections[1].marksPerQuestion).toBe(3);
    expect(planned.sections[2].marksPerQuestion).toBe(5);
    expect(planned.summary.itemCount).toBe(4);
    expect(planned.summary.totalPoints).toBe(1 + 1 + 3 + 5);
    expect(mapCustomSelectQuestionKind('mcq')).toBe(WorksheetQuestionKind.MCQ);
    expect(mapCustomSelectQuestionKind('case_study')).toBe(WorksheetQuestionKind.FREE_RESPONSE);
  });

  it('keeps more than 50 selected questions and preserves within-type order', () => {
    const orderedIds = Array.from({ length: 51 }, (_, index) => `mcq-${index}`);
    const rowsById = new Map(
      orderedIds.map((id) => [id, row({ id, questionType: 'mcq' })]),
    );
    const planned = buildCustomSelectWorksheet({
      title: 'Many questions',
      marksByType: resolveCustomSelectMarks(),
      orderedIds,
      rowsById,
    });
    expect(planned.summary.itemCount).toBe(51);
    expect(planned.sections).toHaveLength(1);
    expect(planned.sections[0].questions.map((question) => question.kbQuestionId)).toEqual(orderedIds);
    expect(planned.summary.totalPoints).toBe(51);
  });
});
