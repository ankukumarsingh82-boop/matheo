import { OntologyEvidencePipelineService } from './ontology-evidence-pipeline.service';
import type { OntologyPool } from './ontology-catalog.service';

/**
 * Smoke: pipeline resolves chapter per question, applies mastery when tagger
 * returns a confident match, and enqueues review when tag/chapter is UNKNOWN.
 */
describe('OntologyEvidencePipelineService smoke', () => {
  const makePrisma = () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    return {
      $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
      studentOntologyEvidenceLink: { deleteMany },
      studentBucketDelta: { deleteMany },
      ontologyTagReview: { deleteMany },
    };
  };

  const pool: OntologyPool = {
    chapterCode: 'C6-CH03-NUMBER-PLAY',
    poolScope: 'chapter',
    resolveStatus: 'ok',
    concepts: [
      {
        conceptId: 'C0263',
        conceptCode: 'CON_C6PLAY_ALG',
        conceptName: 'Algorithmic Number Play',
        description: null,
        importanceWeight: 0.3,
        aliases: null,
      },
    ],
    skills: [],
    misconceptions: [],
    strengths: [],
    skillMisc: [],
    skillStrength: [],
  };

  const classChapters = [
    {
      chapterCode: 'C6-CH03-NUMBER-PLAY',
      titleEn: 'Number Play',
      grade: 6,
    },
    {
      chapterCode: 'C6-CH01-PATTERNS',
      titleEn: 'Patterns in Mathematics',
      grade: 6,
    },
  ];

  const makeChapterResolver = (code = 'C6-CH03-NUMBER-PLAY', title = 'Number Play') => ({
    resolve: jest.fn().mockResolvedValue({
      chapterCode: code,
      chapterTitle: title,
      confidence: 0.9,
      usedLlm: false,
      reasonCode: 'CHAPTER_HEURISTIC_TITLE',
    }),
  });

  it('applies mastery when confidence is high', async () => {
    const catalog = {
      listChaptersForGrade: jest.fn().mockResolvedValue(classChapters),
      loadPoolByChapterCode: jest.fn().mockResolvedValue(pool),
    };
    const tagger = {
      autoApplyThreshold: 0.55,
      tag: jest.fn().mockResolvedValue({
        difficulty: 'hard',
        bloomLevel: 'analyze',
        concepts: [{ conceptId: 'C0263', weight: 1 }],
        skills: [],
        misconceptions: [],
        strengths: [],
        confidence: 0.9,
        reasonCode: 'HEURISTIC_OVERLAP',
        rationale: 'matched',
        unknown: false,
        usedLlm: false,
      }),
    };
    const updater = {
      applyTagResult: jest.fn().mockResolvedValue({ linkIds: ['L1'], deltaIds: ['D1'], applied: true }),
      enqueueUnknown: jest.fn(),
      enqueueChapterUnresolved: jest.fn(),
    };
    const chapterResolver = makeChapterResolver();
    const pipeline = new OntologyEvidencePipelineService(
      makePrisma() as never,
      catalog as never,
      chapterResolver as never,
      tagger as never,
      updater as never,
    );

    const result = await pipeline.processHomeworkSubmission({
      userId: 'u1',
      submissionId: 's1',
      chapterLabel: 'Number Play',
      grade: 6,
      questions: [
        {
          questionNumber: '1',
          worksheetQuestionId: 'wq1',
          prompt: 'Collatz',
          attemptId: 'a1',
          performanceRatio: 0.4,
          errorCodes: ['SIGN'],
          markingSummary: 'sign slip',
          seoIds: ['seo1'],
          seoSummary: 'misconception.error_code=SIGN',
        },
      ],
    });

    expect(result.applied).toBe(1);
    expect(result.reviews).toBe(0);
    expect(catalog.loadPoolByChapterCode).toHaveBeenCalledWith('C6-CH03-NUMBER-PLAY');
    expect(updater.applyTagResult).toHaveBeenCalled();
    expect(updater.enqueueChapterUnresolved).not.toHaveBeenCalled();
    expect(result.questionChapters[0]).toEqual(
      expect.objectContaining({
        chapterCode: 'C6-CH03-NUMBER-PLAY',
        resolveStatus: 'ok',
      }),
    );
  });

  it('resolves different chapters per question', async () => {
    const patternsPool: OntologyPool = {
      ...pool,
      chapterCode: 'C6-CH01-PATTERNS',
      concepts: [
        {
          conceptId: 'C0101',
          conceptCode: 'CON_C6PAT',
          conceptName: 'Patterns',
          description: null,
          importanceWeight: 0.3,
          aliases: null,
        },
      ],
    };
    const catalog = {
      listChaptersForGrade: jest.fn().mockResolvedValue(classChapters),
      loadPoolByChapterCode: jest
        .fn()
        .mockImplementation(async (code: string) =>
          code === 'C6-CH01-PATTERNS' ? patternsPool : pool,
        ),
    };
    const chapterResolver = {
      resolve: jest
        .fn()
        .mockResolvedValueOnce({
          chapterCode: 'C6-CH01-PATTERNS',
          chapterTitle: 'Patterns in Mathematics',
          confidence: 0.9,
          usedLlm: true,
          reasonCode: 'CHAPTER_LLM',
        })
        .mockResolvedValueOnce({
          chapterCode: 'C6-CH03-NUMBER-PLAY',
          chapterTitle: 'Number Play',
          confidence: 0.88,
          usedLlm: true,
          reasonCode: 'CHAPTER_LLM',
        }),
    };
    const tagger = {
      autoApplyThreshold: 0.55,
      tag: jest.fn().mockResolvedValue({
        difficulty: 'medium',
        bloomLevel: 'apply',
        concepts: [{ conceptId: 'C0101', weight: 1 }],
        skills: [],
        misconceptions: [],
        strengths: [],
        confidence: 0.9,
        reasonCode: 'HEURISTIC_OVERLAP',
        rationale: 'matched',
        unknown: false,
        usedLlm: false,
      }),
    };
    const updater = {
      applyTagResult: jest.fn().mockResolvedValue({ linkIds: ['L1'], deltaIds: ['D1'], applied: true }),
      enqueueUnknown: jest.fn(),
      enqueueChapterUnresolved: jest.fn(),
    };
    const pipeline = new OntologyEvidencePipelineService(
      makePrisma() as never,
      catalog as never,
      chapterResolver as never,
      tagger as never,
      updater as never,
    );

    const result = await pipeline.processHomeworkSubmission({
      userId: 'u1',
      submissionId: 's1',
      grade: 6,
      questions: [
        {
          questionNumber: '1',
          worksheetQuestionId: 'wq1',
          prompt: 'Find the next figure in the pattern',
          attemptId: 'a1',
          performanceRatio: 0.5,
          errorCodes: [],
          markingSummary: '',
          seoIds: [],
          seoSummary: '',
        },
        {
          questionNumber: '2',
          worksheetQuestionId: 'wq2',
          prompt: 'Collatz conjecture steps',
          attemptId: 'a2',
          performanceRatio: 0.5,
          errorCodes: [],
          markingSummary: '',
          seoIds: [],
          seoSummary: '',
        },
      ],
    });

    expect(result.questionChapters.map((c) => c.chapterCode)).toEqual([
      'C6-CH01-PATTERNS',
      'C6-CH03-NUMBER-PLAY',
    ]);
    expect(catalog.loadPoolByChapterCode).toHaveBeenCalledWith('C6-CH01-PATTERNS');
    expect(catalog.loadPoolByChapterCode).toHaveBeenCalledWith('C6-CH03-NUMBER-PLAY');
    expect(result.applied).toBe(2);
  });

  it('excludes GRAPH_GAP reviews from submission wipe', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const prisma = {
      $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
      studentOntologyEvidenceLink: { deleteMany },
      studentBucketDelta: { deleteMany },
      ontologyTagReview: { deleteMany },
    };
    const catalog = {
      listChaptersForGrade: jest.fn().mockResolvedValue(classChapters),
      loadPoolByChapterCode: jest.fn().mockResolvedValue(pool),
    };
    const tagger = {
      autoApplyThreshold: 0.55,
      tag: jest.fn().mockResolvedValue({
        difficulty: 'medium',
        bloomLevel: 'apply',
        concepts: [],
        skills: [],
        misconceptions: [],
        strengths: [],
        confidence: 0.1,
        reasonCode: 'UNKNOWN_NO_MATCH',
        rationale: 'no fit',
        unknown: true,
        usedLlm: false,
      }),
    };
    const updater = {
      applyTagResult: jest.fn(),
      enqueueUnknown: jest.fn().mockResolvedValue({ reviewId: 'r1', linkId: 'l1' }),
      enqueueChapterUnresolved: jest.fn(),
    };
    const pipeline = new OntologyEvidencePipelineService(
      prisma as never,
      catalog as never,
      makeChapterResolver() as never,
      tagger as never,
      updater as never,
    );

    await pipeline.processHomeworkSubmission({
      userId: 'u1',
      submissionId: 's1',
      grade: 6,
      questions: [
        {
          questionNumber: '2',
          worksheetQuestionId: 'wq2',
          prompt: '???',
          attemptId: 'a2',
          performanceRatio: 0.5,
          errorCodes: [],
          markingSummary: '',
          seoIds: [],
          seoSummary: '',
        },
      ],
    });

    const reviewWipeCall = deleteMany.mock.calls.find(
      (args) =>
        args[0]?.where &&
        'submissionId' in args[0].where &&
        'NOT' in args[0].where,
    );
    expect(reviewWipeCall).toBeTruthy();
    expect(reviewWipeCall![0].where).toEqual({
      submissionId: 's1',
      NOT: {
        proposedJson: {
          path: ['kind'],
          equals: 'GRAPH_GAP',
        },
      },
    });
  });

  it('enqueues UNKNOWN for human review without applying mastery', async () => {
    const catalog = {
      listChaptersForGrade: jest.fn().mockResolvedValue(classChapters),
      loadPoolByChapterCode: jest.fn().mockResolvedValue(pool),
    };
    const tagger = {
      autoApplyThreshold: 0.55,
      tag: jest.fn().mockResolvedValue({
        difficulty: 'medium',
        bloomLevel: 'apply',
        concepts: [],
        skills: [],
        misconceptions: [],
        strengths: [],
        confidence: 0.1,
        reasonCode: 'UNKNOWN_NO_MATCH',
        rationale: 'no fit',
        unknown: true,
        usedLlm: false,
      }),
    };
    const updater = {
      applyTagResult: jest.fn(),
      enqueueUnknown: jest.fn().mockResolvedValue({ reviewId: 'r1', linkId: 'l1' }),
      enqueueChapterUnresolved: jest.fn(),
    };
    const pipeline = new OntologyEvidencePipelineService(
      makePrisma() as never,
      catalog as never,
      makeChapterResolver() as never,
      tagger as never,
      updater as never,
    );

    const result = await pipeline.processHomeworkSubmission({
      userId: 'u1',
      submissionId: 's1',
      grade: 6,
      questions: [
        {
          questionNumber: '2',
          worksheetQuestionId: 'wq2',
          prompt: '???',
          attemptId: 'a2',
          performanceRatio: 0.5,
          errorCodes: [],
          markingSummary: '',
          seoIds: [],
          seoSummary: '',
        },
      ],
    });

    expect(result.reviews).toBe(1);
    expect(result.applied).toBe(0);
    expect(updater.applyTagResult).not.toHaveBeenCalled();
    expect(updater.enqueueUnknown).toHaveBeenCalled();
    expect(updater.enqueueChapterUnresolved).not.toHaveBeenCalled();
  });

  it('enqueues per-question CHAPTER_UNRESOLVED when chapter cannot be resolved', async () => {
    const catalog = {
      listChaptersForGrade: jest.fn().mockResolvedValue(classChapters),
      loadPoolByChapterCode: jest.fn(),
    };
    const chapterResolver = {
      resolve: jest.fn().mockResolvedValue({
        chapterCode: null,
        chapterTitle: null,
        confidence: 0.1,
        usedLlm: true,
        reasonCode: 'UNKNOWN_CHAPTER_LLM_UNRESOLVED',
      }),
    };
    const tagger = {
      autoApplyThreshold: 0.55,
      tag: jest.fn(),
    };
    const updater = {
      applyTagResult: jest.fn(),
      enqueueUnknown: jest.fn(),
      enqueueChapterUnresolved: jest.fn().mockResolvedValue({ reviewId: 'ch-r1' }),
    };
    const pipeline = new OntologyEvidencePipelineService(
      makePrisma() as never,
      catalog as never,
      chapterResolver as never,
      tagger as never,
      updater as never,
    );

    const result = await pipeline.processHomeworkSubmission({
      userId: 'u1',
      submissionId: 's1',
      chapterLabel: null,
      grade: 6,
      questions: [
        {
          questionNumber: '1',
          worksheetQuestionId: 'wq1',
          prompt: 'Patterns',
          attemptId: 'a1',
          performanceRatio: 0.2,
          errorCodes: [],
          markingSummary: '',
          seoIds: ['seo1'],
          seoSummary: '',
        },
        {
          questionNumber: '2',
          worksheetQuestionId: 'wq2',
          prompt: 'More',
          attemptId: 'a2',
          performanceRatio: 0.5,
          errorCodes: [],
          markingSummary: '',
          seoIds: [],
          seoSummary: '',
        },
      ],
    });

    expect(result).toEqual(
      expect.objectContaining({ processed: 2, applied: 0, reviews: 2 }),
    );
    expect(tagger.tag).not.toHaveBeenCalled();
    expect(updater.applyTagResult).not.toHaveBeenCalled();
    expect(updater.enqueueChapterUnresolved).toHaveBeenCalledTimes(2);
    expect(updater.enqueueChapterUnresolved).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        submissionId: 's1',
        resolveStatus: 'unresolved',
        questionNumber: '1',
        attemptId: 'a1',
        questionCount: 1,
      }),
    );
  });

  it('enqueues CHAPTER_UNRESOLVED for empty_chapter resolveStatus on that question', async () => {
    const emptyChapterPool: OntologyPool = {
      chapterCode: 'C6-CH99-MISSING',
      poolScope: 'empty',
      resolveStatus: 'empty_chapter',
      concepts: [],
      skills: [],
      misconceptions: [],
      strengths: [],
      skillMisc: [],
      skillStrength: [],
    };
    const catalog = {
      listChaptersForGrade: jest.fn().mockResolvedValue([
        { chapterCode: 'C6-CH99-MISSING', titleEn: 'Missing Chapter', grade: 6 },
      ]),
      loadPoolByChapterCode: jest.fn().mockResolvedValue(emptyChapterPool),
    };
    const chapterResolver = {
      resolve: jest.fn().mockResolvedValue({
        chapterCode: 'C6-CH99-MISSING',
        chapterTitle: 'Missing Chapter',
        confidence: 0.9,
        usedLlm: false,
        reasonCode: 'CHAPTER_HEURISTIC_TITLE',
      }),
    };
    const tagger = { autoApplyThreshold: 0.55, tag: jest.fn() };
    const updater = {
      applyTagResult: jest.fn(),
      enqueueUnknown: jest.fn(),
      enqueueChapterUnresolved: jest.fn().mockResolvedValue({ reviewId: 'ch-r2' }),
    };
    const pipeline = new OntologyEvidencePipelineService(
      makePrisma() as never,
      catalog as never,
      chapterResolver as never,
      tagger as never,
      updater as never,
    );

    const result = await pipeline.processHomeworkSubmission({
      userId: 'u1',
      submissionId: 's2',
      chapterLabel: 'Missing Chapter',
      grade: 6,
      questions: [
        {
          questionNumber: '1',
          worksheetQuestionId: 'wq1',
          prompt: 'x',
          attemptId: 'a1',
          performanceRatio: 1,
          errorCodes: [],
          markingSummary: '',
          seoIds: [],
          seoSummary: '',
        },
      ],
    });

    expect(result.reviews).toBe(1);
    expect(result.applied).toBe(0);
    expect(tagger.tag).not.toHaveBeenCalled();
    expect(updater.enqueueChapterUnresolved).toHaveBeenCalledWith(
      expect.objectContaining({
        resolveStatus: 'empty_chapter',
        chapterCode: 'C6-CH99-MISSING',
        questionNumber: '1',
      }),
    );
  });
});
