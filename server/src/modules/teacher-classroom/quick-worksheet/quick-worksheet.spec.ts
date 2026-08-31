import { expandSectionsToSlots, summarizeSections } from './section-expander';
import { allocateChaptersToSlots } from './chapter-allocator';
import {
  difficultyBandsForProfile,
  difficultyConstraintForSection,
  kbQuestionTypesForSection,
  mapSectionTypeToKbType,
  matchesDifficultyConstraint,
  pickTargetDifficulty,
  rankShortEasyBloomFallback,
} from './candidate-ranker';
import {
  allocateConceptsToSlots,
  buildRemainingThenFallbackQueue,
} from './concept-allocator';
import {
  chapterPoolKey,
  fallbackSelections,
  groupSelectionsByPool,
  hardExcludePoolKey,
  primarySelections,
} from './chapter-pool';
import {
  canUseCandidate,
  markCandidateUsed,
} from './constraints';
import { QuickWorksheetPlanner } from './quick-worksheet.planner';
import {
  buildHardExcludeByChapterAndKbType,
  hardExcludeUsedIdsForPool,
  newClassQuestionUsageRows,
} from './usage-policy';
import { validateQuickWorksheet } from './validator';
import type { KbQuestionRow } from '../../kb/kb.types';
import type { PlannerContext, QuickWorksheetRequest, WorksheetSectionSpec } from './types';
import {
  assertLocalDumpAllowed,
  buildDumpAllWorksheet,
  LOCAL_DUMP_PRODUCTION_MESSAGE,
} from './dump-all-new-ingest';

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

  it('maps HARD onto MEDIUM for Science and Physics', () => {
    expect(pickTargetDifficulty('hard', 50)).toBe('HARD');
    expect(pickTargetDifficulty('hard', 50, 'Science')).toBe('MEDIUM');
    expect(pickTargetDifficulty('hard', 50, 'physics')).toBe('MEDIUM');
    expect(pickTargetDifficulty('hard', 50, 'Mathematics')).toBe('HARD');
    expect(difficultyBandsForProfile('hard', 'Science')).toEqual(['MEDIUM', 'EASY']);
    expect(difficultyBandsForProfile('hard')).toEqual(['HARD', 'MEDIUM', 'EASY']);
  });
});

describe('quick-worksheet usage-policy (per-class 80% rule)', () => {
  it('hard-excludes used pool ids while under 80%', () => {
    const pool = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']; // 10
    const used = ['a', 'b', 'c']; // 30%
    const excluded = hardExcludeUsedIdsForPool({ poolIds: pool, usedIds: used });
    expect([...excluded].sort()).toEqual(['a', 'b', 'c']);
  });

  it('allows reuse once the class has used 80% of the type pool', () => {
    const pool = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const used = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']; // 80%
    const excluded = hardExcludeUsedIdsForPool({ poolIds: pool, usedIds: used });
    expect(excluded.size).toBe(0);
  });

  it('is scoped per class (9A exclusions do not affect 9B)', () => {
    const pool = ['q1', 'q2', 'q3', 'q4', 'q5'];
    const classA = hardExcludeUsedIdsForPool({
      poolIds: pool,
      usedIds: ['q1', 'q2'],
    });
    const classB = hardExcludeUsedIdsForPool({
      poolIds: pool,
      usedIds: [],
    });
    expect(classA.has('q1')).toBe(true);
    expect(classB.size).toBe(0);
  });

  it('builds hard-exclude maps per chapter and KB type independently', () => {
    const map = buildHardExcludeByChapterAndKbType({
      poolIdsByChapterAndKbType: new Map([
        ['class10_mathematics_01::mcq', ['m1', 'm2', 'm3', 'm4', 'm5']],
        ['class10_mathematics_02::mcq', ['n1', 'n2', 'n3', 'n4', 'n5']],
        ['class10_mathematics_01::case_study', ['c1', 'c2', 'c3', 'c4', 'c5']],
      ]),
      usedIds: ['m1', 'm2', 'n1', 'c1'],
    });
    expect(map.get('class10_mathematics_01::mcq')?.has('m1')).toBe(true);
    expect(map.get('class10_mathematics_02::mcq')?.has('n1')).toBe(true);
    expect(map.get('class10_mathematics_01::case_study')?.has('c1')).toBe(true);
    expect(map.get('class10_mathematics_01::mcq')?.has('n1')).toBe(false);
  });

  it('allows repeats on a chapter that hit 80% while another chapter still excludes', () => {
    const map = buildHardExcludeByChapterAndKbType({
      poolIdsByChapterAndKbType: new Map([
        ['ch1::mcq', ['a1', 'a2', 'a3', 'a4', 'a5']],
        ['ch2::mcq', ['b1', 'b2', 'b3', 'b4', 'b5']],
      ]),
      usedIds: ['a1', 'a2', 'a3', 'a4', 'b1'],
    });
    expect(map.get('ch1::mcq')?.size).toBe(0);
    expect(map.get('ch2::mcq')?.has('b1')).toBe(true);
  });

  it('records only unpublished class usage rows', () => {
    const rows = newClassQuestionUsageRows({
      teacherId: 'teacher-1',
      classId: 'class-9a',
      questionIds: ['q1', 'q2', 'q1', null, 'q3'],
      alreadyUsed: ['q2'],
    });
    expect(rows).toEqual([
      { teacherId: 'teacher-1', classId: 'class-9a', questionId: 'q1' },
      { teacherId: 'teacher-1', classId: 'class-9a', questionId: 'q3' },
    ]);
  });
});

describe('quick-worksheet chapter-pool', () => {
  it('treats two Linear Polynomials documents as one canonical pool', () => {
    const groups = groupSelectionsByPool([
      {
        documentId: 'a478e7f5-9875-4e1c-a69b-eaf37236b8e9',
        chapterNumber: 2,
        canonicalChapterId: 'class9_mathematics_02',
      },
      {
        documentId: '6a7c959b-1754-4920-bf77-2d8aabdc734d',
        chapterNumber: 2,
        canonicalChapterId: 'class9_mathematics_02',
      },
    ]);
    expect(groups.size).toBe(1);
    expect(groups.get('class9_mathematics_02')).toHaveLength(2);
    expect(
      hardExcludePoolKey(chapterPoolKey({ documentId: 'doc', chapterNumber: 2, canonicalChapterId: 'class9_mathematics_02' }), 'mcq'),
    ).toBe('class9_mathematics_02::mcq');
  });
});

describe('quick-worksheet concept-allocator (remaining unused mix)', () => {
  const baseSlot = {
    slotId: 'a-0',
    sectionId: 'a',
    sectionLabel: 'A',
    sectionQuestionType: 'mcq' as const,
    marksPerQuestion: 1,
    documentId: 'doc-1',
    chapterNumber: 1,
    concept: '',
    targetDifficulty: 'MEDIUM',
    slotIndex: 0,
  };

  it('distributes the first worksheet proportional to remaining (full bank) counts', () => {
    const slots = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((index) => ({
      ...baseSlot,
      slotId: `a-${index}`,
      slotIndex: index,
    }));
    const allocated = allocateConceptsToSlots(
      slots,
      [
        { documentId: 'doc-1', chapterNumber: 1, concept: 'C0232', questionType: 'mcq', count: 64 },
        { documentId: 'doc-1', chapterNumber: 1, concept: 'C0339', questionType: 'mcq', count: 41 },
        { documentId: 'doc-1', chapterNumber: 1, concept: 'C0231', questionType: 'mcq', count: 33 },
        { documentId: 'doc-1', chapterNumber: 1, concept: 'C0338', questionType: 'mcq', count: 18 },
        { documentId: 'doc-1', chapterNumber: 1, concept: 'C0336', questionType: 'mcq', count: 7 },
      ],
      'mcq',
    );
    const counts = allocated.reduce<Record<string, number>>((acc, slot) => {
      acc[slot.concept] = (acc[slot.concept] ?? 0) + 1;
      return acc;
    }, {});
    expect(counts.C0232 ?? 0).toBeGreaterThan(counts.C0336 ?? 0);
    expect(counts.C0232 ?? 0).toBeGreaterThanOrEqual(counts.C0339 ?? 0);
    expect(Object.keys(counts).length).toBeGreaterThan(1);
  });

  it('drops a depleted concept and redistributes to remaining unused concepts', () => {
    const slots = [0, 1, 2, 3].map((index) => ({
      ...baseSlot,
      slotId: `a-${index}`,
      slotIndex: index,
    }));
    const allocated = allocateConceptsToSlots(
      slots,
      [
        { documentId: 'doc-1', chapterNumber: 1, concept: 'C0232', questionType: 'mcq', count: 3 },
        { documentId: 'doc-1', chapterNumber: 1, concept: 'C0336', questionType: 'mcq', count: 0 },
      ],
      'mcq',
    );
    expect(allocated.every((slot) => slot.concept === 'C0232')).toBe(true);
  });

  it('after unused are exhausted, leftover slots fall back to the full-bank mix (repeats)', () => {
    const queue = buildRemainingThenFallbackQueue(
      [{ concept: 'C0232', weight: 1 }],
      [
        { concept: 'C0232', weight: 2 },
        { concept: 'C0336', weight: 2 },
      ],
      5,
    );
    expect(queue.slice(0, 1)).toEqual(['C0232']);
    expect(queue).toHaveLength(5);
    expect(queue.slice(1)).toEqual(expect.arrayContaining(['C0232', 'C0336']));
  });

  it('combines remaining counts across both Linear Polynomials documents', () => {
    const slots = [0, 1, 2, 3].map((index) => ({
      ...baseSlot,
      slotId: `a-${index}`,
      slotIndex: index,
      documentId: index < 2 ? 'doc-a' : 'doc-b',
      chapterNumber: 2,
      canonicalChapterId: 'class9_mathematics_02',
    }));
    const allocated = allocateConceptsToSlots(
      slots,
      [
        { documentId: 'doc-a', chapterNumber: 2, concept: 'C0232', questionType: 'mcq', count: 10 },
        { documentId: 'doc-b', chapterNumber: 2, concept: 'C0231', questionType: 'mcq', count: 10 },
      ],
      'mcq',
    );
    const concepts = new Set(allocated.map((slot) => slot.concept));
    expect(concepts.has('C0232')).toBe(true);
    expect(concepts.has('C0231')).toBe(true);
  });
});

describe('quick-worksheet constraints (placeholder graph)', () => {
  function emptyContext(): PlannerContext {
    return {
      request: {} as QuickWorksheetRequest,
      usedQuestionIds: new Set(),
      usedDuplicateClusters: new Set(),
      reasoningGraphCounts: new Map(),
      recentUsageIds: new Set(),
      hardExcludeByChapterAndKbType: new Map(),
    };
  }

  function mcq(id: string): KbQuestionRow {
    return {
      id,
      documentId: 'new-ch6',
      chapterNumber: 6,
      questionType: 'mcq',
      difficulty: 'MEDIUM',
      bloomLevel: 'APPLY',
      primaryConcept: 'lines',
      reasoningGraph: 'worksheet_simple_ontology',
      duplicateCluster: null,
      qualityScore: 0.8,
      marks: null,
      expectedTimeSec: null,
      body: `Q ${id}`,
      answer: 'A',
      options: ['A', 'B', 'C', 'D'],
      subQuestions: null,
      concepts: ['lines'],
      confidence: 0.8,
    };
  }

  it('does not cap a worksheet at 2 questions that share the ingest placeholder graph', () => {
    const context = emptyContext();
    const taken: string[] = [];
    for (let i = 1; i <= 10; i += 1) {
      const candidate = mcq(`q${i}`);
      expect(canUseCandidate(candidate, context)).toBe(true);
      markCandidateUsed(candidate, context);
      taken.push(candidate.id);
    }
    expect(taken).toHaveLength(10);
    expect(context.reasoningGraphCounts.size).toBe(0);
  });

  it('rejects a candidate whose LaTeX cannot render', () => {
    const context = emptyContext();
    expect(canUseCandidate(mcq('ok'), context)).toBe(true);
    expect(canUseCandidate({ ...mcq('broken'), body: '\\frac{1}{' }, context)).toBe(false);
  });
});

describe('quick-worksheet difficulty split', () => {
  it('sends EASY short_answer to Very Short and MEDIUM/HARD to Short', () => {
    const vsa = difficultyConstraintForSection('very_short');
    const short = difficultyConstraintForSection('short');
    expect(matchesDifficultyConstraint('EASY', vsa)).toBe(true);
    expect(matchesDifficultyConstraint('MEDIUM', vsa)).toBe(false);
    expect(matchesDifficultyConstraint(null, vsa)).toBe(false);
    expect(matchesDifficultyConstraint('MEDIUM', short)).toBe(true);
    expect(matchesDifficultyConstraint('HARD', short)).toBe(true);
    expect(matchesDifficultyConstraint('EASY', short)).toBe(false);
    expect(matchesDifficultyConstraint(null, short)).toBe(true);
  });

  it('ranks leftover EASY Short fallback APPLY then UNDERSTAND then REMEMBER', () => {
    const ranked = rankShortEasyBloomFallback(
      [
        { id: 'r', bloomLevel: 'REMEMBER' },
        { id: 'u', bloomLevel: 'UNDERSTAND' },
        { id: 'a', bloomLevel: 'APPLY' },
      ] as KbQuestionRow[],
      new Set(),
    );
    expect(ranked.map((item) => item.id)).toEqual(['a', 'u', 'r']);
  });
});

describe('quick-worksheet source fallback order', () => {
  it('keeps sort_order 0 as primary and sort_order 1 as fallback', () => {
    const selections = [
      { documentId: 'new', chapterNumber: 6, sortOrder: 0 },
      { documentId: 'old', chapterNumber: 6, sortOrder: 1 },
    ];
    expect(primarySelections(selections).map((item) => item.documentId)).toEqual(['new']);
    expect(fallbackSelections(selections).map((item) => item.documentId)).toEqual(['old']);
  });
});

describe('quick-worksheet validator labels', () => {
  it('does not print Section Section A', () => {
    const result = validateQuickWorksheet(
      {
        classLevel: '9',
        subject: 'Mathematics',
        chapterNumbers: [6],
        chapterSelections: [{ documentId: 'new', chapterNumber: 6 }],
        difficulty: 'medium',
        sections: [
          {
            id: 'a',
            label: 'Section A',
            questionType: 'mcq',
            questionCount: 10,
            marksPerQuestion: 1,
          },
        ],
      },
      {
        summary: { sectionCount: 1, itemCount: 2, totalPoints: 2 },
        sections: [
          {
            id: 'a',
            label: 'Section A',
            questionType: 'mcq',
            marksPerQuestion: 1,
            sectionPoints: 2,
            questions: [],
          },
        ],
      },
    );
    expect(result.warnings.some((warning) => warning.includes('Section Section'))).toBe(false);
    expect(result.warnings).toContain('Section A: only 0/10 questions filled.');
  });
});

describe('quick-worksheet planner fallback + placeholder graph', () => {
  const NEW_DOC = '3dbb8635-dd49-4a87-a470-91714289af3a';
  const OLD_DOC = '02484871-1a9b-4915-9808-549ef2cef26f';

  function row(overrides: Partial<KbQuestionRow> & Pick<KbQuestionRow, 'id' | 'questionType'>): KbQuestionRow {
    return {
      documentId: NEW_DOC,
      chapterNumber: 6,
      difficulty: 'MEDIUM',
      bloomLevel: 'APPLY',
      primaryConcept: 'lines',
      reasoningGraph: 'worksheet_simple_ontology',
      duplicateCluster: null,
      qualityScore: 0.8,
      marks: null,
      expectedTimeSec: null,
      body: overrides.id,
      answer: 'A',
      options: overrides.questionType === 'mcq' ? ['A', 'B'] : null,
      subQuestions: null,
      concepts: ['lines'],
      confidence: 0.8,
      ...overrides,
    };
  }

  function mockPlanner(bank: KbQuestionRow[]) {
    const kbRepo = {
      fetchQuestionIdsForSelections: jest.fn(async (
        selections: Array<{ documentId: string; chapterNumber: number }>,
        types: string[],
      ) =>
        bank
          .filter(
            (item) =>
              selections.some(
                (selection) =>
                  selection.documentId === item.documentId &&
                  selection.chapterNumber === item.chapterNumber,
              ) && types.map((type) => type.toLowerCase()).includes(item.questionType.toLowerCase()),
          )
          .map((item) => item.id),
      ),
      fetchChapterQuestionStatsForSelections: jest.fn(async (
        selections: Array<{ documentId: string; chapterNumber: number }>,
      ) => {
        const counts = new Map<string, { documentId: string; chapterNumber: number; concept: string; questionType: string; count: number }>();
        for (const item of bank) {
          if (
            !selections.some(
              (selection) =>
                selection.documentId === item.documentId && selection.chapterNumber === item.chapterNumber,
            )
          ) {
            continue;
          }
          const key = `${item.documentId}:${item.chapterNumber}:${item.primaryConcept}:${item.questionType}`;
          const existing = counts.get(key);
          if (existing) existing.count += 1;
          else {
            counts.set(key, {
              documentId: item.documentId,
              chapterNumber: item.chapterNumber,
              concept: item.primaryConcept ?? 'general',
              questionType: item.questionType,
              count: 1,
            });
          }
        }
        return [...counts.values()];
      }),
      fetchCandidatesForSlot: jest.fn(async (query: {
        chapterSelections?: Array<{ documentId: string; chapterNumber: number }>;
        questionTypes?: string[];
        questionType: string;
        requiredDifficulties?: string[];
        allowNullDifficulty?: boolean;
        excludeIds: string[];
        concept?: string;
      }) => {
        const types = (query.questionTypes?.length ? query.questionTypes : [query.questionType]).map((type) =>
          type.toLowerCase(),
        );
        return bank.filter((item) => {
          if (query.excludeIds.includes(item.id)) return false;
          if (
            !query.chapterSelections?.some(
              (selection) =>
                selection.documentId === item.documentId && selection.chapterNumber === item.chapterNumber,
            )
          ) {
            return false;
          }
          if (!types.includes(item.questionType.toLowerCase())) return false;
          if (query.concept && (item.primaryConcept ?? 'general') !== query.concept) return false;
          if (query.requiredDifficulties?.length) {
            const band = item.difficulty?.toUpperCase();
            if (!band) return Boolean(query.allowNullDifficulty);
            if (!query.requiredDifficulties.includes(band)) return false;
          }
          return true;
        });
      }),
    };
    return new QuickWorksheetPlanner(kbRepo as never);
  }

  const baseRequest = (sections: WorksheetSectionSpec[]): QuickWorksheetRequest => ({
    documentId: NEW_DOC,
    classLevel: '9',
    subject: 'Mathematics',
    chapterNumbers: [6],
    chapterSelections: [
      {
        documentId: NEW_DOC,
        chapterNumber: 6,
        canonicalChapterId: 'class9_mathematics_06',
        sortOrder: 0,
      },
      {
        documentId: OLD_DOC,
        chapterNumber: 1,
        canonicalChapterId: 'class9_mathematics_06',
        sortOrder: 1,
      },
    ],
    difficulty: 'medium',
    sections,
  });

  it('fills a 10-MCQ section from 36 placeholder-graph MCQs', async () => {
    const bank = Array.from({ length: 36 }, (_, index) =>
      row({ id: `mcq-${index + 1}`, questionType: 'mcq' }),
    );
    const planner = mockPlanner(bank);
    const result = await planner.planQuickWorksheet(
      baseRequest([
        { id: 'a', label: 'Section A', questionType: 'mcq', questionCount: 10, marksPerQuestion: 1 },
      ]),
    );
    expect(result.sections[0].questions).toHaveLength(10);
  });

  it('leaves Case Study empty when the combined pool has no case_study types', async () => {
    const bank = [
      row({ id: 'mcq-1', questionType: 'mcq' }),
      row({ id: 'long-1', questionType: 'long_answer' }),
    ];
    const planner = mockPlanner(bank);
    const result = await planner.planQuickWorksheet(
      baseRequest([
        {
          id: 'e',
          label: 'Section E',
          questionType: 'case_study',
          questionCount: 2,
          marksPerQuestion: 4,
        },
      ]),
    );
    expect(result.sections[0].questions).toHaveLength(0);
  });

  it('fills remaining MCQ slots from sort_order 1 after the new ingest is exhausted', async () => {
    const bank = [
      row({ id: 'new-1', questionType: 'mcq' }),
      row({ id: 'new-2', questionType: 'mcq' }),
      row({
        id: 'old-1',
        questionType: 'mcq',
        documentId: OLD_DOC,
        chapterNumber: 1,
        reasoningGraph: 'real-graph-a',
      }),
      row({
        id: 'old-2',
        questionType: 'mcq',
        documentId: OLD_DOC,
        chapterNumber: 1,
        reasoningGraph: 'real-graph-b',
      }),
    ];
    const planner = mockPlanner(bank);
    const result = await planner.planQuickWorksheet(
      baseRequest([
        { id: 'a', label: 'Section A', questionType: 'mcq', questionCount: 4, marksPerQuestion: 1 },
      ]),
    );
    const ids = result.sections[0].questions.map((question) => question.kbQuestionId).sort();
    expect(ids).toEqual(['new-1', 'new-2', 'old-1', 'old-2']);
  });

  it('routes EASY short_answer to Very Short and MEDIUM to Short', async () => {
    const bank = [
      row({ id: 'easy-1', questionType: 'short_answer', difficulty: 'EASY' }),
      row({ id: 'med-1', questionType: 'short_answer', difficulty: 'MEDIUM' }),
      row({
        id: 'old-easy',
        questionType: 'short_answer',
        difficulty: 'EASY',
        documentId: OLD_DOC,
        chapterNumber: 1,
      }),
    ];
    const planner = mockPlanner(bank);
    const result = await planner.planQuickWorksheet(
      baseRequest([
        {
          id: 'b',
          label: 'Section B',
          questionType: 'very_short',
          questionCount: 2,
          marksPerQuestion: 1,
        },
        {
          id: 'c',
          label: 'Section C',
          questionType: 'short',
          questionCount: 1,
          marksPerQuestion: 2,
        },
      ]),
    );
    const vsa = result.sections.find((section) => section.id === 'b')?.questions.map((q) => q.kbQuestionId) ?? [];
    const short = result.sections.find((section) => section.id === 'c')?.questions.map((q) => q.kbQuestionId) ?? [];
    expect(vsa.sort()).toEqual(['easy-1', 'old-easy']);
    expect(short).toEqual(['med-1']);
  });

  it('fills leftover Short slots from EASY APPLY then UNDERSTAND then REMEMBER', async () => {
    const bank = [
      row({ id: 'med-1', questionType: 'short_answer', difficulty: 'MEDIUM', bloomLevel: 'APPLY' }),
      row({ id: 'easy-remember', questionType: 'short_answer', difficulty: 'EASY', bloomLevel: 'REMEMBER' }),
      row({ id: 'easy-understand', questionType: 'short_answer', difficulty: 'EASY', bloomLevel: 'UNDERSTAND' }),
      row({ id: 'easy-apply', questionType: 'short_answer', difficulty: 'EASY', bloomLevel: 'APPLY' }),
    ];
    const planner = mockPlanner(bank);
    const result = await planner.planQuickWorksheet(
      baseRequest([
        {
          id: 'c',
          label: 'Section C',
          questionType: 'short',
          questionCount: 4,
          marksPerQuestion: 2,
        },
      ]),
    );
    expect(result.sections[0].questions.map((question) => question.kbQuestionId).sort()).toEqual([
      'easy-apply',
      'easy-remember',
      'easy-understand',
      'med-1',
    ]);
  });

  it('does not reuse Very Short EASY ids when Short falls back to EASY', async () => {
    const bank = [
      row({ id: 'easy-vsa-1', questionType: 'short_answer', difficulty: 'EASY', bloomLevel: 'REMEMBER' }),
      row({ id: 'easy-vsa-2', questionType: 'short_answer', difficulty: 'EASY', bloomLevel: 'REMEMBER' }),
      row({ id: 'med-1', questionType: 'short_answer', difficulty: 'MEDIUM', bloomLevel: 'APPLY' }),
      row({ id: 'easy-apply', questionType: 'short_answer', difficulty: 'EASY', bloomLevel: 'APPLY' }),
      row({ id: 'easy-understand', questionType: 'short_answer', difficulty: 'EASY', bloomLevel: 'UNDERSTAND' }),
      row({ id: 'easy-remember', questionType: 'short_answer', difficulty: 'EASY', bloomLevel: 'REMEMBER' }),
    ];
    const planner = mockPlanner(bank);
    const result = await planner.planQuickWorksheet(
      baseRequest([
        {
          id: 'b',
          label: 'Section B',
          questionType: 'very_short',
          questionCount: 2,
          marksPerQuestion: 1,
        },
        {
          id: 'c',
          label: 'Section C',
          questionType: 'short',
          questionCount: 4,
          marksPerQuestion: 2,
        },
      ]),
    );
    const vsa = result.sections.find((section) => section.id === 'b')?.questions.map((q) => q.kbQuestionId) ?? [];
    const short = result.sections.find((section) => section.id === 'c')?.questions.map((q) => q.kbQuestionId) ?? [];
    expect(vsa.sort()).toEqual(['easy-vsa-1', 'easy-vsa-2']);
    expect(short.sort()).toEqual(['easy-apply', 'easy-remember', 'easy-understand', 'med-1']);
    expect(short.some((id) => vsa.includes(id))).toBe(false);
  });

  it('fills 5 Short slots from 2 MEDIUM plus leftover EASY without an availability gap', async () => {
    const bank = [
      row({ id: 'med-1', questionType: 'short_answer', difficulty: 'MEDIUM' }),
      row({ id: 'med-2', questionType: 'short_answer', difficulty: 'MEDIUM' }),
      ...Array.from({ length: 8 }, (_, index) =>
        row({
          id: `easy-${index + 1}`,
          questionType: 'short_answer',
          difficulty: 'EASY',
          bloomLevel: index < 3 ? 'APPLY' : index < 6 ? 'UNDERSTAND' : 'REMEMBER',
        }),
      ),
    ];
    const planner = mockPlanner(bank);
    const result = await planner.planQuickWorksheet(
      baseRequest([
        {
          id: 'c',
          label: 'Section C: Short Answer',
          questionType: 'short',
          questionCount: 5,
          marksPerQuestion: 2,
        },
      ]),
    );
    expect(result.sections[0].questions).toHaveLength(5);
    expect(result.validation.warnings.some((warning) => warning.includes('only 2/5'))).toBe(false);
    expect(result.validation.warnings.some((warning) => /only \d+\/5/.test(warning))).toBe(false);
  });

  it('copies KB figure URLs onto planned question metadata', async () => {
    const url =
      'https://vedorakbdiag.blob.core.windows.net/diagrams/worksheet_simple/doc/q/d1.png';
    const bank = [
      row({
        id: 'long-fig',
        questionType: 'long_answer',
        imageUrl: url,
        imageRequired: true,
        diagrams: [{ diagram_id: 'd1', storage_uri: url, description: 'Circle' }],
      }),
    ];
    const planner = mockPlanner(bank);
    const result = await planner.planQuickWorksheet(
      baseRequest([
        { id: 'd', label: 'Section D', questionType: 'long', questionCount: 1, marksPerQuestion: 4 },
      ]),
    );
    expect(result.sections[0].questions[0].metadata).toMatchObject({
      diagramImageUrls: [url],
      needsDiagram: true,
    });
  });
});

describe('dump-all new ingest', () => {
  it('puts every short_answer in Short and never creates Very Short', () => {
    const result = buildDumpAllWorksheet(
      [
        {
          id: 's1',
          documentId: 'new',
          chapterNumber: 6,
          questionType: 'short_answer',
          difficulty: 'EASY',
          bloomLevel: null,
          primaryConcept: 'lines',
          reasoningGraph: 'worksheet_simple_ontology',
          duplicateCluster: null,
          qualityScore: null,
          marks: null,
          expectedTimeSec: null,
          body: 'easy short',
          answer: null,
          options: null,
          subQuestions: null,
          concepts: [],
          confidence: null,
        },
        {
          id: 's2',
          documentId: 'new',
          chapterNumber: 6,
          questionType: 'short_answer',
          difficulty: 'HARD',
          bloomLevel: null,
          primaryConcept: 'lines',
          reasoningGraph: 'worksheet_simple_ontology',
          duplicateCluster: null,
          qualityScore: null,
          marks: null,
          expectedTimeSec: null,
          body: 'hard short',
          answer: null,
          options: null,
          subQuestions: null,
          concepts: [],
          confidence: null,
        },
      ],
      {
        classLevel: '9',
        subject: 'Mathematics',
        chapterNumbers: [6],
        chapterSelections: [{ documentId: 'new', chapterNumber: 6, sortOrder: 0 }],
        difficulty: 'medium',
        sections: [],
      },
    );
    expect(result.sections.map((section) => section.questionType)).toEqual(['short']);
    expect(result.sections[0].questions).toHaveLength(2);
  });

  it('dumps 77 MCQs without the 50-item cap and omits empty case study', () => {
    const mcqs = Array.from({ length: 77 }, (_, index) => ({
      id: `mcq-${index + 1}`,
      documentId: 'new',
      chapterNumber: 6,
      questionType: 'mcq',
      difficulty: 'MEDIUM',
      bloomLevel: null,
      primaryConcept: 'lines',
      reasoningGraph: 'worksheet_simple_ontology',
      duplicateCluster: null,
      qualityScore: null,
      marks: null,
      expectedTimeSec: null,
      body: `Q ${index + 1}`,
      answer: 'A',
      options: ['A', 'B'],
      subQuestions: null,
      concepts: [],
      confidence: null,
    }));
    const result = buildDumpAllWorksheet(mcqs, {
      classLevel: '9',
      subject: 'Mathematics',
      chapterNumbers: [6],
      chapterSelections: [{ documentId: 'new', chapterNumber: 6, sortOrder: 0 }],
      difficulty: 'medium',
      sections: [],
    });
    expect(result.summary.itemCount).toBe(77);
    expect(result.sections[0].questions).toHaveLength(77);
    expect(result.sections.some((section) => section.questionType === 'case_study')).toBe(false);
  });

  it('rejects dumpAll in production', () => {
    expect(() => assertLocalDumpAllowed('production')).toThrow(LOCAL_DUMP_PRODUCTION_MESSAGE);
    expect(() => assertLocalDumpAllowed('test')).not.toThrow();
  });

  it('copies KB figure URLs onto dump question metadata', () => {
    const url =
      'https://vedorakbdiag.blob.core.windows.net/diagrams/worksheet_simple/doc/q75/d1.png';
    const result = buildDumpAllWorksheet(
      [
        {
          id: 'q75',
          documentId: 'new',
          chapterNumber: 5,
          questionType: 'long_answer',
          difficulty: 'MEDIUM',
          bloomLevel: null,
          primaryConcept: 'circles',
          reasoningGraph: 'worksheet_simple_ontology',
          duplicateCluster: null,
          qualityScore: null,
          marks: null,
          expectedTimeSec: null,
          body: 'In the below figure, if ∠OAB = 40°',
          answer: null,
          options: null,
          subQuestions: null,
          concepts: [],
          confidence: null,
          imageUrl: url,
          imageRequired: true,
          diagrams: [{ diagram_id: 'd1', storage_uri: url, description: 'Circle' }],
        },
        {
          id: 'q-plain',
          documentId: 'new',
          chapterNumber: 5,
          questionType: 'long_answer',
          difficulty: 'MEDIUM',
          bloomLevel: null,
          primaryConcept: 'circles',
          reasoningGraph: 'worksheet_simple_ontology',
          duplicateCluster: null,
          qualityScore: null,
          marks: null,
          expectedTimeSec: null,
          body: 'No figure',
          answer: null,
          options: null,
          subQuestions: null,
          concepts: [],
          confidence: null,
        },
      ],
      {
        classLevel: '9',
        subject: 'Mathematics',
        chapterNumbers: [5],
        chapterSelections: [{ documentId: 'new', chapterNumber: 5, sortOrder: 0 }],
        difficulty: 'medium',
        sections: [],
      },
    );
    const figured = result.sections[0].questions.find((question) => question.kbQuestionId === 'q75');
    const plain = result.sections[0].questions.find((question) => question.kbQuestionId === 'q-plain');
    expect(figured?.metadata).toMatchObject({
      diagramImageUrls: [url],
      needsDiagram: true,
    });
    expect(plain?.metadata.diagramImageUrls).toEqual([]);
    expect(plain?.metadata.needsDiagram).toBe(false);
  });
});
