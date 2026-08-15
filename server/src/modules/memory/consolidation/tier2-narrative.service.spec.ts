import { MemoryNoteTier } from '@prisma/client';
import { Tier2NarrativeService } from './tier2-narrative.service';

describe('Tier2NarrativeService', () => {
  it('Loose path: Job A repeated_misconception alone is enough to generate a chapter note', async () => {
    const prisma = {
      studentConsolidatedPattern: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'pat-a',
            patternType: 'repeated_misconception',
            relatedIds: ['LOGIC'],
            occurrenceCount: 3,
            confidence: 0.75,
          },
        ]),
      },
      ontologyConcept: { findMany: jest.fn().mockResolvedValue([]) },
      studentConceptMastery: { findMany: jest.fn().mockResolvedValue([]) },
      studentMisconceptionState: { findMany: jest.fn().mockResolvedValue([]) },
      studentStrengthState: { findMany: jest.fn().mockResolvedValue([]) },
      ontologyChapter: {
        findUnique: jest.fn().mockResolvedValue({ titleEn: 'Patterns in Mathematics' }),
      },
      studentMemoryNote: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({ id: 'note-loose' }),
      },
    };
    const llm = { isReady: () => false, generate: jest.fn() };
    const svc = new Tier2NarrativeService(prisma as never, llm as never);

    const result = await svc.regenerateChapterNote({
      userId: 'u1',
      chapterCode: 'C6-CH01-PATTERNS',
    });

    expect(result.generated).toBe(true);
    expect(result.noteId).toBe('note-loose');
    expect(prisma.studentMemoryNote.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sourceConsolidationIds: ['pat-a'],
          noteText: expect.stringContaining('LOGIC'),
        }),
      }),
    );
  });

  it('does not generate when there are no patterns', async () => {
    const prisma = {
      studentConsolidatedPattern: { findMany: jest.fn().mockResolvedValue([]) },
      studentMemoryNote: { updateMany: jest.fn(), create: jest.fn() },
    };
    const llm = { isReady: () => true, generate: jest.fn() };
    const svc = new Tier2NarrativeService(prisma as never, llm as never);

    const result = await svc.regenerateChapterNote({
      userId: 'u1',
      chapterCode: 'C6-CH01-PATTERNS',
    });

    expect(result.generated).toBe(false);
    expect(llm.generate).not.toHaveBeenCalled();
    expect(prisma.studentMemoryNote.create).not.toHaveBeenCalled();
  });

  it('marks prior note stale and creates current note (LLM path)', async () => {
    const prisma = {
      studentConsolidatedPattern: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'pat1',
            patternType: 'repeated_misconception',
            relatedIds: ['SIGN'],
            occurrenceCount: 3,
            confidence: 0.8,
          },
        ]),
      },
      ontologyConcept: { findMany: jest.fn().mockResolvedValue([]) },
      studentConceptMastery: { findMany: jest.fn().mockResolvedValue([]) },
      studentMisconceptionState: { findMany: jest.fn().mockResolvedValue([]) },
      studentStrengthState: { findMany: jest.fn().mockResolvedValue([]) },
      ontologyChapter: {
        findUnique: jest.fn().mockResolvedValue({ titleEn: 'Patterns in Mathematics' }),
      },
      studentMemoryNote: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue({ id: 'note1' }),
      },
    };
    const llm = {
      isReady: () => true,
      generate: jest.fn().mockResolvedValue({
        text: 'Rohan shows a repeated SIGN slip in Patterns across multiple episodes.',
        inputTokens: 10,
        outputTokens: 20,
      }),
    };
    const svc = new Tier2NarrativeService(prisma as never, llm as never);

    const result = await svc.regenerateChapterNote({
      userId: 'u1',
      chapterCode: 'C6-CH01-PATTERNS',
    });

    expect(result.generated).toBe(true);
    expect(result.noteId).toBe('note1');
    expect(llm.generate).toHaveBeenCalled();
    expect(prisma.studentMemoryNote.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tier: MemoryNoteTier.chapter,
          isCurrent: true,
        }),
        data: { isCurrent: false },
      }),
    );
    expect(prisma.studentMemoryNote.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isCurrent: true,
          sourceConsolidationIds: ['pat1'],
          noteText: expect.stringContaining('SIGN'),
        }),
      }),
    );
  });

  it('falls back to template when LLM is not ready', async () => {
    const prisma = {
      studentConsolidatedPattern: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'pat1',
            patternType: 'streak',
            relatedIds: ['INTERP'],
            occurrenceCount: 3,
            confidence: 0.7,
          },
        ]),
      },
      ontologyConcept: { findMany: jest.fn().mockResolvedValue([]) },
      studentConceptMastery: { findMany: jest.fn().mockResolvedValue([]) },
      studentMisconceptionState: { findMany: jest.fn().mockResolvedValue([]) },
      studentStrengthState: { findMany: jest.fn().mockResolvedValue([]) },
      ontologyChapter: {
        findUnique: jest.fn().mockResolvedValue({ titleEn: 'Patterns in Mathematics' }),
      },
      studentMemoryNote: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({ id: 'note2' }),
      },
    };
    const llm = { isReady: () => false, generate: jest.fn() };
    const svc = new Tier2NarrativeService(prisma as never, llm as never);

    await svc.regenerateChapterNote({ userId: 'u1', chapterCode: 'C6-CH01-PATTERNS' });

    expect(llm.generate).not.toHaveBeenCalled();
    expect(prisma.studentMemoryNote.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          noteText: expect.stringContaining('streak'),
          metadata: expect.objectContaining({ usedLlm: false }),
        }),
      }),
    );
  });
});
