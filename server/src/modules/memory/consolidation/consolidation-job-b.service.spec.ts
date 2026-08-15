import { ConsolidationPatternType } from '@prisma/client';
import { ConsolidationJobBService } from './consolidation-job-b.service';

describe('ConsolidationJobBService', () => {
  it('resets cursor and calls Tier2 only when patterns change', async () => {
    const tier2 = { regenerateChapterNote: jest.fn().mockResolvedValue({ noteId: 'n1', generated: true }) };
    const upserted = {
      id: 'p1',
      occurrenceCount: 2,
      confidence: 0.7,
      sourceEpisodeIds: ['a1', 'a2'],
    };
    const prisma = {
      consolidationCursor: {
        findUnique: jest.fn().mockResolvedValue({
          lastScanAt: new Date('2026-07-01'),
          episodesSinceLastScan: 6,
        }),
        upsert: jest.fn().mockResolvedValue({ episodesSinceLastScan: 0 }),
      },
      studentEvidenceObservation: {
        findMany: jest
          .fn()
          // chapter attempt ids
          .mockResolvedValueOnce([{ attemptId: 'a1' }, { attemptId: 'a2' }])
          // seo rows for those attempts
          .mockResolvedValueOnce([
            { id: 's1', attemptId: 'a1', family: 'misconception', dimension: 'error_code', value: 'SIGN' },
            { id: 's2', attemptId: 'a1', family: 'misconception', dimension: 'error_code', value: 'INTERP' },
            { id: 's3', attemptId: 'a2', family: 'misconception', dimension: 'error_code', value: 'SIGN' },
            { id: 's4', attemptId: 'a2', family: 'misconception', dimension: 'error_code', value: 'INTERP' },
          ]),
      },
      attempt: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'a1',
            assignmentSubmissionId: 'sub1',
            worksheetQuestionId: 'wq1',
            createdAt: new Date('2026-08-01'),
            errorCodes: ['SIGN', 'INTERP'],
            worksheetQuestion: { position: 0 },
          },
          {
            id: 'a2',
            assignmentSubmissionId: 'sub1',
            worksheetQuestionId: 'wq2',
            createdAt: new Date('2026-08-02'),
            errorCodes: ['SIGN', 'INTERP'],
            worksheetQuestion: { position: 1 },
          },
        ]),
      },
      studentConsolidatedPattern: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue(upserted),
      },
      ontologyConcept: { findMany: jest.fn().mockResolvedValue([]) },
      studentBucketDelta: { findMany: jest.fn().mockResolvedValue([]) },
      studentOntologyEvidenceLink: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const svc = new ConsolidationJobBService(prisma as never, tier2 as never);
    const result = await svc.scanStudentChapter({
      userId: 'u1',
      chapterCode: 'C6-CH01-PATTERNS',
      chapterLabel: 'Patterns in Mathematics',
    });

    expect(result.patternsChanged).toBe(true);
    expect(prisma.consolidationCursor.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ episodesSinceLastScan: 0 }),
      }),
    );
    expect(tier2.regenerateChapterNote).toHaveBeenCalledWith({
      userId: 'u1',
      chapterCode: 'C6-CH01-PATTERNS',
    });
    expect(prisma.studentConsolidatedPattern.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          patternType: ConsolidationPatternType.co_occurrence,
        }),
      }),
    );
  });

  it('does not call Tier2 when nothing changes', async () => {
    const tier2 = { regenerateChapterNote: jest.fn() };
    const prisma = {
      consolidationCursor: {
        findUnique: jest.fn().mockResolvedValue({ lastScanAt: null, episodesSinceLastScan: 6 }),
        upsert: jest.fn().mockResolvedValue({ episodesSinceLastScan: 0 }),
      },
      studentEvidenceObservation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      ontologyConcept: { findMany: jest.fn().mockResolvedValue([]) },
      attempt: { findMany: jest.fn() },
      studentConsolidatedPattern: { findUnique: jest.fn(), upsert: jest.fn() },
      studentBucketDelta: { findMany: jest.fn() },
      studentOntologyEvidenceLink: { findMany: jest.fn() },
    };

    const svc = new ConsolidationJobBService(prisma as never, tier2 as never);
    const result = await svc.scanStudentChapter({
      userId: 'u1',
      chapterCode: 'C6-CH01-PATTERNS',
      chapterLabel: 'Patterns in Mathematics',
    });

    expect(result.patternsChanged).toBe(false);
    expect(tier2.regenerateChapterNote).not.toHaveBeenCalled();
  });
});
