import { WorksheetQuestionKind } from '@prisma/client';
import type { KbQuestionRow } from '../../kb/kb.types';
import {
  classifyKbRowToSectionType,
  rankBrowseCandidates,
  browseSourcePriorityByDocument,
} from '../quick-worksheet/candidate-ranker';
import { mapConceptTagsToOptions } from './concept-labels';
import {
  catalogMathChapterCode,
  ontologyConceptsToOptions,
  parseBookChapterNumber,
  parseCurriculumGrade,
  parseOntologySubject,
  pickOntologyChapterCode,
} from './ontology-chapter-lookup';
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

  it('lists all primary-document questions before fallback even when fallback quality is higher', () => {
    const primary = Array.from({ length: 40 }, (_, index) =>
      row({
        id: `primary-${String(index).padStart(2, '0')}`,
        documentId: 'worksheet-simple',
        questionType: 'mcq',
        qualityScore: 0.1,
        difficulty: 'HARD',
        bloomLevel: 'CREATE',
      }),
    );
    const fallback = Array.from({ length: 60 }, (_, index) =>
      row({
        id: `fallback-${String(index).padStart(2, '0')}`,
        documentId: 'old-book',
        questionType: 'mcq',
        qualityScore: 0.99,
        difficulty: 'MEDIUM',
        bloomLevel: 'REMEMBER',
      }),
    );
    const sourceByDocument = browseSourcePriorityByDocument([
      { documentId: 'worksheet-simple', sortOrder: 0, weight: 1 },
      { documentId: 'old-book', sortOrder: 1, weight: 1 },
    ]);
    const ranked = rankBrowseCandidates([...fallback, ...primary], new Set(), sourceByDocument);
    expect(ranked.slice(0, 40).map((item) => item.documentId)).toEqual(Array(40).fill('worksheet-simple'));
    expect(ranked.slice(40).map((item) => item.documentId)).toEqual(Array(60).fill('old-book'));
  });

  it('lists RD Sharma (higher weight) before exercise PDFs at the same sort_order', () => {
    const sourceByDocument = browseSourcePriorityByDocument([
      { documentId: 'rd-sharma', sortOrder: 0, weight: 1 },
      { documentId: 'exercise', sortOrder: 0, weight: 0.9 },
    ]);
    const ranked = rankBrowseCandidates(
      [
        row({
          id: 'ex-high',
          documentId: 'exercise',
          questionType: 'mcq',
          qualityScore: 0.99,
          difficulty: 'MEDIUM',
          bloomLevel: 'REMEMBER',
        }),
        row({
          id: 'rd-low',
          documentId: 'rd-sharma',
          questionType: 'mcq',
          qualityScore: 0.1,
          difficulty: 'HARD',
          bloomLevel: 'CREATE',
        }),
      ],
      new Set(),
      sourceByDocument,
    );
    expect(ranked.map((item) => item.id)).toEqual(['rd-low', 'ex-high']);
  });
});

describe('custom-select concept labels', () => {
  it('prefers ontology names and drops opaque IDs without a name', () => {
    expect(
      mapConceptTagsToOptions(
        ['C0232', 'general', 'CON_MISSING', '11111111-1111-1111-1111-111111111111', 'real_numbers'],
        [{ conceptCode: 'C0232', conceptId: 'concept-232', conceptName: 'Polynomials' }],
      ),
    ).toEqual([
      { code: 'C0232', name: 'Polynomials', codes: ['C0232'] },
      { code: 'real_numbers', name: 'Real Numbers', codes: ['real_numbers'] },
    ]);
  });

  it('keeps one option per display name and remembers every sibling tag', () => {
    expect(
      mapConceptTagsToOptions(
        ['C1111', 'C2222', 'C1111'],
        [
          { conceptCode: 'C1111', conceptId: 'concept-1111', conceptName: 'Linear Polynomial' },
          { conceptCode: 'C2222', conceptId: 'concept-2222', conceptName: 'Linear Polynomial' },
        ],
      ),
    ).toEqual([
      {
        code: 'C1111',
        name: 'Linear Polynomial',
        codes: ['C1111', 'C2222'],
      },
    ]);
  });

  it('merges extra spaces and identical labels into one option', () => {
    expect(
      mapConceptTagsToOptions(
        ['C1', 'C2'],
        [
          { conceptCode: 'C1', conceptId: 'id-1', conceptName: 'Definition Of A Polynomial' },
          { conceptCode: 'C2', conceptId: 'id-2', conceptName: '  Definition  Of A Polynomial  ' },
        ],
      ),
    ).toEqual([
      {
        code: 'C1',
        name: 'Definition Of A Polynomial',
        codes: ['C1', 'C2'],
      },
    ]);
  });

  it('merges light variants: plurals, filler words, and word order', () => {
    const items = mapConceptTagsToOptions(
      ['DEG1', 'DEG2', 'CLS1', 'CLS2', 'LIN1', 'LIN2', 'TERM1', 'TERM2', 'BUILD'],
      [
        { conceptCode: 'DEG1', conceptId: 'd1', conceptName: 'Degree Of A Polynomial' },
        { conceptCode: 'DEG2', conceptId: 'd2', conceptName: 'Degree Of Polynomials' },
        { conceptCode: 'CLS1', conceptId: 'c1', conceptName: 'Classification Of Polynomials' },
        { conceptCode: 'CLS2', conceptId: 'c2', conceptName: 'Polynomial Classification' },
        { conceptCode: 'LIN1', conceptId: 'l1', conceptName: 'Linear Polynomials' },
        { conceptCode: 'LIN2', conceptId: 'l2', conceptName: 'Linear Polynomial' },
        { conceptCode: 'TERM1', conceptId: 't1', conceptName: 'Constant Term In Polynomials' },
        { conceptCode: 'TERM2', conceptId: 't2', conceptName: 'Constant Term Of A Polynomial' },
        { conceptCode: 'BUILD', conceptId: 'b1', conceptName: 'Linear Polynomial Construction' },
      ],
    );
    expect(items).toEqual([
      { code: 'TERM1', name: 'Constant Term In Polynomials', codes: ['TERM1', 'TERM2'] },
      { code: 'DEG1', name: 'Degree Of Polynomials', codes: ['DEG1', 'DEG2'] },
      { code: 'LIN1', name: 'Linear Polynomial', codes: ['LIN1', 'LIN2'] },
      { code: 'BUILD', name: 'Linear Polynomial Construction', codes: ['BUILD'] },
      { code: 'CLS1', name: 'Polynomial Classification', codes: ['CLS1', 'CLS2'] },
    ]);
  });

  it('does not merge evaluating with evaluation-of', () => {
    expect(
      mapConceptTagsToOptions(
        ['E1', 'E2'],
        [
          { conceptCode: 'E1', conceptId: 'e1', conceptName: 'Evaluating Polynomials' },
          { conceptCode: 'E2', conceptId: 'e2', conceptName: 'Evaluation Of Polynomials' },
        ],
      ),
    ).toEqual([
      { code: 'E1', name: 'Evaluating Polynomials', codes: ['E1'] },
      { code: 'E2', name: 'Evaluation Of Polynomials', codes: ['E2'] },
    ]);
  });
});

describe('ontology chapter lookup', () => {
  it('parses class level, subject, and canonical chapter ids', () => {
    expect(parseCurriculumGrade('9')).toBe(9);
    expect(parseCurriculumGrade('CLASS_9')).toBe(9);
    expect(parseCurriculumGrade('class_09')).toBe(9);
    expect(parseOntologySubject('Mathematics')).toBe('math');
    expect(parseOntologySubject('Science')).toBe('physics');
    expect(parseBookChapterNumber({ canonicalChapterId: 'class9_mathematics_05' })).toBe(5);
    expect(parseBookChapterNumber({ canonicalChapterId: 'class9_science_04', chapterNumber: '4' })).toBe(4);
    expect(pickOntologyChapterCode(
      [{ chapterCode: 'C9-CH01-COORDINATE-GEOM' }, { chapterCode: 'C9-CH05-CIRCLES' }],
      5,
    )).toBe('C9-CH05-CIRCLES');
    expect(pickOntologyChapterCode(
      [{ chapterCode: 'P9-CH04-MOTION' }, { chapterCode: 'P9-CH06-FORCES' }],
      4,
    )).toBe('P9-CH04-MOTION');
    expect(catalogMathChapterCode(9, 1)).toBe('C9-CH01-COORDINATE-GEOM');
    expect(catalogMathChapterCode(9, 5)).toBe('C9-CH05-CIRCLES');
  });

  it('builds dropdown options from ontology rows only', () => {
    expect(
      ontologyConceptsToOptions([
        { conceptCode: 'CON_C9CIRC_CHORD', conceptId: 'C0242', conceptName: 'Chord Properties' },
        { conceptCode: 'C0401', conceptId: 'PC0401', conceptName: 'Motion and Position' },
      ]),
    ).toEqual([
      {
        code: 'CON_C9CIRC_CHORD',
        name: 'Chord Properties',
        codes: ['CON_C9CIRC_CHORD', 'C0242'],
      },
      {
        code: 'C0401',
        name: 'Motion and Position',
        codes: ['C0401', 'PC0401'],
      },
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

  it('skips questions whose LaTeX cannot render', () => {
    const planned = buildCustomSelectWorksheet({
      title: 'Chapter 1',
      marksByType: resolveCustomSelectMarks(),
      orderedIds: ['ok', 'broken'],
      rowsById: new Map([
        ['ok', row({ id: 'ok', questionType: 'mcq' })],
        ['broken', row({ id: 'broken', questionType: 'mcq', body: '\\frac{1}{' })],
      ]),
    });
    expect(planned.summary.itemCount).toBe(1);
    expect(planned.sections[0].questions.map((question) => question.kbQuestionId)).toEqual(['ok']);
  });
});
