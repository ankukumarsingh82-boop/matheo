import { OntologyCatalogService } from './ontology-catalog.service';

describe('OntologyCatalogService.loadPool', () => {
  it('does not fall back to class-wide concepts when chapter label is unknown', async () => {
    const prisma = {
      ontologyChapter: {
        findMany: jest.fn().mockResolvedValue([
          { chapterCode: 'C6-CH01-PATTERNS', titleEn: 'Patterns in Mathematics', grade: 6 },
        ]),
      },
      ontologyConcept: {
        findMany: jest.fn().mockResolvedValue([
          {
            conceptId: 'C1',
            conceptCode: 'CON_OTHER',
            conceptName: 'Other',
            description: null,
            importanceWeight: 0.2,
            aliases: null,
            chapterCode: 'C6-CH02',
          },
        ]),
      },
      ontologySkill: { findMany: jest.fn() },
      ontologySkillMisconception: { findMany: jest.fn() },
      ontologySkillStrength: { findMany: jest.fn() },
      ontologyMisconception: { findMany: jest.fn() },
      ontologyStrength: { findMany: jest.fn() },
    };

    const catalog = new OntologyCatalogService(prisma as never);
    const pool = await catalog.loadPool({
      chapterLabel: 'Totally Unknown Chapter XYZ',
      grade: 6,
      ncertClass: 'CLASS_6',
    });

    expect(pool.poolScope).toBe('empty');
    expect(pool.resolveStatus).toBe('unresolved');
    expect(pool.concepts).toEqual([]);
    // Must not load class-wide concepts when chapter resolve fails.
    expect(prisma.ontologyConcept.findMany).not.toHaveBeenCalled();
  });

  it('returns empty_chapter when chapter resolves but has no concepts', async () => {
    const prisma = {
      ontologyChapter: {
        findMany: jest.fn().mockResolvedValue([
          { chapterCode: 'C6-CH01-PATTERNS', titleEn: 'Patterns in Mathematics', grade: 6 },
        ]),
      },
      ontologyConcept: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      ontologySkill: { findMany: jest.fn().mockResolvedValue([]) },
      ontologySkillMisconception: { findMany: jest.fn() },
      ontologySkillStrength: { findMany: jest.fn() },
      ontologyMisconception: { findMany: jest.fn().mockResolvedValue([]) },
      ontologyStrength: { findMany: jest.fn() },
    };

    const catalog = new OntologyCatalogService(prisma as never);
    const pool = await catalog.loadPool({
      chapterLabel: 'Patterns in Mathematics',
      grade: 6,
    });

    expect(pool.poolScope).toBe('empty');
    expect(pool.resolveStatus).toBe('empty_chapter');
    expect(pool.chapterCode).toBe('C6-CH01-PATTERNS');
    expect(pool.concepts).toEqual([]);
  });

  it('returns chapter pool with resolveStatus ok when concepts exist', async () => {
    const prisma = {
      ontologyChapter: {
        findMany: jest.fn().mockResolvedValue([
          { chapterCode: 'C6-CH01-PATTERNS', titleEn: 'Patterns in Mathematics', grade: 6 },
        ]),
      },
      ontologyConcept: {
        findMany: jest.fn().mockResolvedValue([
          {
            conceptId: 'C1',
            conceptCode: 'CON_C6PAT_SEQ',
            conceptName: 'Sequences',
            description: null,
            importanceWeight: 0.2,
            aliases: null,
            chapterCode: 'C6-CH01-PATTERNS',
          },
        ]),
      },
      ontologySkill: { findMany: jest.fn().mockResolvedValue([]) },
      ontologySkillMisconception: { findMany: jest.fn().mockResolvedValue([]) },
      ontologySkillStrength: { findMany: jest.fn().mockResolvedValue([]) },
      ontologyMisconception: { findMany: jest.fn().mockResolvedValue([]) },
      ontologyStrength: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const catalog = new OntologyCatalogService(prisma as never);
    const pool = await catalog.loadPool({
      chapterLabel: 'Patterns in Mathematics',
      grade: 6,
    });

    expect(pool.poolScope).toBe('chapter');
    expect(pool.resolveStatus).toBe('ok');
    expect(pool.chapterCode).toBe('C6-CH01-PATTERNS');
    expect(pool.concepts).toHaveLength(1);
  });

  it('lists chapters for a grade only from the math catalog', async () => {
    const prisma = {
      ontologyChapter: {
        findMany: jest.fn().mockResolvedValue([
          { chapterCode: 'C9-CH01-COORDINATE-GEOM', titleEn: 'Coordinates', grade: 9 },
        ]),
      },
    };

    const catalog = new OntologyCatalogService(prisma as never);
    const chapters = await catalog.listChaptersForGrade(9);

    expect(chapters).toHaveLength(1);
    expect(prisma.ontologyChapter.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { grade: 9, status: 'active', subject: 'math' },
      }),
    );
  });
});
