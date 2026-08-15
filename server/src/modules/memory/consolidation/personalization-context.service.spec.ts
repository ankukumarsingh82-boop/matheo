import { PersonalizationContextService } from './personalization-context.service';
import { PERSONALIZATION_PACK_VERSION } from './consolidation.constants';

describe('PersonalizationContextService', () => {
  it('returns unresolved pack when chapter cannot be resolved', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', name: 'Rohan', gradeLevel: 'CLASS_6' }) },
    };
    const catalog = { resolveChapterCode: jest.fn().mockResolvedValue(null) };
    const svc = new PersonalizationContextService(prisma as never, catalog as never);

    const pack = await svc.getPersonalizationContext({
      userId: 'u1',
      chapterLabel: 'Nope',
      grade: 6,
    });

    expect(pack.unresolvedChapter).toBe(true);
    expect(pack.patterns).toEqual([]);
    expect(pack.tier2Note).toBeNull();
    expect(pack.packVersion).toBe(PERSONALIZATION_PACK_VERSION);
  });

  it('assembles note + patterns + semantic for a chapter', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', name: 'Rohan', gradeLevel: 'CLASS_6' }) },
      studentMemoryNote: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'n1',
          noteText: 'Chapter note',
          generatedAt: new Date('2026-08-10'),
          sourceConsolidationIds: ['p1'],
        }),
      },
      studentConsolidatedPattern: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p1',
            patternType: 'repeated_misconception',
            relatedIds: ['SIGN'],
            occurrenceCount: 2,
            confidence: 0.7,
            sourceEpisodeIds: ['a1', 'a2'],
            updatedAt: new Date('2026-08-10'),
          },
        ]),
      },
      consolidationCursor: {
        findUnique: jest.fn().mockResolvedValue({
          episodesSinceLastScan: 2,
          lastScanAt: new Date('2026-08-09'),
          lastEpisodeAt: new Date('2026-08-10'),
        }),
      },
      ontologyConcept: {
        findMany: jest.fn().mockResolvedValue([{ conceptId: 'C1' }]),
      },
      studentConceptMastery: {
        findMany: jest.fn().mockResolvedValue([
          {
            conceptId: 'C1',
            mastery: 0.4,
            confidence: 0.5,
            concept: { conceptCode: 'CON_X', conceptName: 'X' },
          },
        ]),
      },
      studentMisconceptionState: { findMany: jest.fn().mockResolvedValue([]) },
      studentStrengthState: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const catalog = { resolveChapterCode: jest.fn() };
    const svc = new PersonalizationContextService(prisma as never, catalog as never);

    const pack = await svc.getPersonalizationContext({
      userId: 'u1',
      chapterCode: 'C6-CH01-PATTERNS',
    });

    expect(pack.unresolvedChapter).toBe(false);
    expect(pack.tier2Note?.noteText).toBe('Chapter note');
    expect(pack.patterns).toHaveLength(1);
    expect(pack.semantic.concepts[0].conceptCode).toBe('CON_X');
    expect(pack.cursor?.episodesSinceLastScan).toBe(2);
  });
});
