import { ConsolidationPatternType } from '@prisma/client';
import { ConsolidationJobAService } from './consolidation-job-a.service';
import { CONSOLIDATION_EPISODE_THRESHOLD } from './consolidation.constants';

describe('ConsolidationJobAService', () => {
  const catalog = {
    resolveChapterCode: jest.fn(),
  };

  function makePrisma(overrides: Record<string, unknown> = {}) {
    return {
      ontologyChapter: {
        findUnique: jest.fn().mockResolvedValue({ titleEn: 'Patterns in Mathematics' }),
      },
      studentEvidenceObservation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      studentConsolidatedPattern: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockImplementation(async ({ create }) => ({
          id: 'p1',
          ...create,
          occurrenceCount: create.occurrenceCount,
          confidence: create.confidence,
          sourceEpisodeIds: create.sourceEpisodeIds,
        })),
      },
      consolidationCursor: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockImplementation(async ({ create, update }) => ({
          id: 'c1',
          episodesSinceLastScan:
            create?.episodesSinceLastScan ??
            (update?.episodesSinceLastScan?.increment ?? 0),
          lastCountedSubmissionId: create?.lastCountedSubmissionId ?? update?.lastCountedSubmissionId,
        })),
      },
      ...overrides,
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('skips when chapter cannot be resolved', async () => {
    catalog.resolveChapterCode.mockResolvedValue(null);
    const prisma = makePrisma();
    const svc = new ConsolidationJobAService(prisma as never, catalog as never);

    const result = await svc.processSubmission({
      userId: 'u1',
      submissionId: 's1',
      chapterLabel: 'Unknown',
      grade: 6,
      attempts: [{ attemptId: 'a1', errorCodes: ['SIGN'] }],
    });

    expect(result.chapterCode).toBeNull();
    expect(result.patternsUpserted).toBe(0);
    expect(prisma.studentConsolidatedPattern.upsert).not.toHaveBeenCalled();
  });

  it('upserts repeated_misconception when prior chapter attempt shares error code', async () => {
    catalog.resolveChapterCode.mockResolvedValue('C6-CH01-PATTERNS');
    const prisma = makePrisma();
    prisma.studentEvidenceObservation.findMany
      .mockResolvedValueOnce([
        { attemptId: 'a0', createdAt: new Date('2026-08-01') },
      ])
      .mockResolvedValueOnce([
        {
          id: 'seo1',
          attemptId: 'a0',
          createdAt: new Date('2026-08-01'),
        },
      ]);

    const svc = new ConsolidationJobAService(prisma as never, catalog as never);
    const result = await svc.processSubmission({
      userId: 'u1',
      submissionId: 's1',
      chapterLabel: 'Patterns in Mathematics',
      grade: 6,
      attempts: [{ attemptId: 'a1', errorCodes: ['SIGN'] }],
    });

    expect(result.chapterCode).toBe('C6-CH01-PATTERNS');
    expect(result.patternsUpserted).toBe(1);
    expect(prisma.studentConsolidatedPattern.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          patternType: ConsolidationPatternType.repeated_misconception,
          relatedIds: ['SIGN'],
          occurrenceCount: 2,
        }),
      }),
    );
  });

  it('does not double-count cursor on same submission regrade', async () => {
    catalog.resolveChapterCode.mockResolvedValue('C6-CH01-PATTERNS');
    const prisma = makePrisma({
      consolidationCursor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'c1',
          episodesSinceLastScan: 3,
          lastCountedSubmissionId: 's1',
        }),
        upsert: jest.fn(),
      },
    });
    const svc = new ConsolidationJobAService(prisma as never, catalog as never);

    const result = await svc.processSubmission({
      userId: 'u1',
      submissionId: 's1',
      chapterLabel: 'Patterns in Mathematics',
      grade: 6,
      attempts: [
        { attemptId: 'a1', errorCodes: [] },
        { attemptId: 'a2', errorCodes: [] },
      ],
    });

    expect(result.episodesSinceLastScan).toBe(3);
    expect(prisma.consolidationCursor.upsert).not.toHaveBeenCalled();
  });

  it('flags shouldRunJobB when cursor reaches threshold', async () => {
    catalog.resolveChapterCode.mockResolvedValue('C6-CH01-PATTERNS');
    const prisma = makePrisma({
      consolidationCursor: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({
          episodesSinceLastScan: CONSOLIDATION_EPISODE_THRESHOLD,
          lastCountedSubmissionId: 's2',
        }),
      },
    });
    const svc = new ConsolidationJobAService(prisma as never, catalog as never);

    const result = await svc.processSubmission({
      userId: 'u1',
      submissionId: 's2',
      chapterLabel: 'Patterns in Mathematics',
      grade: 6,
      attempts: Array.from({ length: CONSOLIDATION_EPISODE_THRESHOLD }, (_, i) => ({
        attemptId: `a${i}`,
        errorCodes: [],
      })),
    });

    expect(result.shouldRunJobB).toBe(true);
  });

  it('accepts explicit chapterCode without label resolve', async () => {
    catalog.resolveChapterCode.mockResolvedValue(null);
    const prisma = makePrisma();
    prisma.studentEvidenceObservation.findMany
      .mockResolvedValueOnce([{ attemptId: 'a0' }])
      .mockResolvedValueOnce([
        { id: 'seo1', attemptId: 'a0', createdAt: new Date('2026-08-01') },
      ]);
    const svc = new ConsolidationJobAService(prisma as never, catalog as never);

    const result = await svc.processSubmission({
      userId: 'u1',
      submissionId: 's3',
      chapterCode: 'C6-CH01-PATTERNS',
      attempts: [{ attemptId: 'a1', errorCodes: ['LOGIC'] }],
    });

    expect(catalog.resolveChapterCode).not.toHaveBeenCalled();
    expect(result.chapterCode).toBe('C6-CH01-PATTERNS');
    expect(result.patternsUpserted).toBe(1);
  });

  it('splits cursor bumps when caller groups attempts per chapter', async () => {
    catalog.resolveChapterCode.mockResolvedValue(null);
    const prisma = makePrisma();
    const svc = new ConsolidationJobAService(prisma as never, catalog as never);

    await svc.processSubmission({
      userId: 'u1',
      submissionId: 's4',
      chapterCode: 'C6-CH01-PATTERNS',
      attempts: Array.from({ length: 5 }, (_, i) => ({
        attemptId: `p${i}`,
        errorCodes: [],
      })),
    });
    await svc.processSubmission({
      userId: 'u1',
      submissionId: 's4',
      chapterCode: 'C6-CH04-LINES',
      attempts: Array.from({ length: 3 }, (_, i) => ({
        attemptId: `l${i}`,
        errorCodes: [],
      })),
    });

    expect(prisma.consolidationCursor.upsert).toHaveBeenCalledTimes(2);
    expect(prisma.consolidationCursor.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          chapterCode: 'C6-CH01-PATTERNS',
          episodesSinceLastScan: 5,
        }),
      }),
    );
    expect(prisma.consolidationCursor.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          chapterCode: 'C6-CH04-LINES',
          episodesSinceLastScan: 3,
        }),
      }),
    );
  });
});
