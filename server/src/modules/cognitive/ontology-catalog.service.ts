import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export type OntologyPoolResolveStatus = 'ok' | 'unresolved' | 'empty_chapter';

/** Math homework tagging stays on the math catalog until physics tagging is wired. */
const DEFAULT_CATALOG_SUBJECT = 'math';

export type OntologyPool = {
  chapterCode: string | null;
  poolScope: 'chapter' | 'class' | 'empty';
  /** How chapter resolution finished. Mastery only runs when resolveStatus === 'ok'. */
  resolveStatus: OntologyPoolResolveStatus;
  concepts: Array<{
    conceptId: string;
    conceptCode: string;
    conceptName: string;
    description: string | null;
    importanceWeight: number | null;
    aliases: string | null;
  }>;
  skills: Array<{
    skillId: string;
    skillCode: string;
    skillName: string;
    conceptId: string;
    learningOutcomeText: string | null;
  }>;
  misconceptions: Array<{
    misconceptionId: string;
    misconceptionCode: string;
    label: string;
    description: string | null;
    mapsToErrorCode: string | null;
    aliases: string | null;
    embeddingText: string | null;
  }>;
  strengths: Array<{
    strengthId: string;
    strengthCode: string;
    label: string;
    description: string | null;
    embeddingText: string | null;
  }>;
  skillMisc: Array<{ skillId: string; misconceptionId: string }>;
  skillStrength: Array<{ skillId: string; strengthId: string }>;
};

function emptyPool(
  resolveStatus: Exclude<OntologyPoolResolveStatus, 'ok'>,
  chapterCode: string | null = null,
): OntologyPool {
  return {
    chapterCode,
    poolScope: 'empty',
    resolveStatus,
    concepts: [],
    skills: [],
    misconceptions: [],
    strengths: [],
    skillMisc: [],
    skillStrength: [],
  };
}

@Injectable()
export class OntologyCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveChapterCode(
    chapterLabel: string | null | undefined,
    grade: number | null | undefined,
  ): Promise<string | null> {
    const label = (chapterLabel ?? '').trim();
    if (!label) return null;

    const chapters = await this.prisma.ontologyChapter.findMany({
      where: {
        subject: DEFAULT_CATALOG_SUBJECT,
        ...(grade ? { OR: [{ grade }, { grade: { gte: 0 } }] } : {}),
      },
      select: { chapterCode: true, titleEn: true, grade: true },
    });

    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const target = norm(label);
    if (!target) return null;

    let best: { code: string; score: number } | null = null;
    for (const ch of chapters) {
      const title = norm(ch.titleEn);
      const code = norm(ch.chapterCode);
      let score = 0;
      if (title === target || code === target) score = 1;
      else if (title.includes(target) || target.includes(title)) score = 0.85;
      else {
        const tt = new Set(target.split(' '));
        const words = title.split(' ');
        const hit = words.filter((w) => tt.has(w)).length;
        score = words.length ? hit / words.length : 0;
      }
      if (grade != null && ch.grade === grade) score += 0.05;
      if (!best || score > best.score) best = { code: ch.chapterCode, score };
    }
    return best && best.score >= 0.45 ? best.code : null;
  }

  async listChaptersForGrade(grade: number | null | undefined): Promise<
    Array<{ chapterCode: string; titleEn: string; grade: number }>
  > {
    if (grade == null || !Number.isFinite(grade)) return [];
    return this.prisma.ontologyChapter.findMany({
      where: { grade, status: 'active', subject: DEFAULT_CATALOG_SUBJECT },
      select: { chapterCode: true, titleEn: true, grade: true },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async loadPool(input: {
    chapterLabel?: string | null;
    grade?: number | null;
    ncertClass?: string | null;
  }): Promise<OntologyPool> {
    // No class-wide fallback: wrong/missing chapter must ask for human help
    // rather than tagging against an unbounded class pool.
    void input.ncertClass;
    const chapterCode = await this.resolveChapterCode(input.chapterLabel, input.grade ?? null);

    if (!chapterCode) {
      return emptyPool('unresolved');
    }

    return this.loadPoolByChapterCode(chapterCode);
  }

  async loadPoolByChapterCode(chapterCode: string | null | undefined): Promise<OntologyPool> {
    const code = (chapterCode ?? '').trim();
    if (!code) return emptyPool('unresolved');

    const pool = await this.loadChapterPool(code);
    if (pool.concepts.length) return pool;

    return emptyPool('empty_chapter', code);
  }

  private async loadChapterPool(chapterCode: string): Promise<OntologyPool> {
    const concepts = await this.prisma.ontologyConcept.findMany({
      where: { chapterCode, status: 'active' },
    });
    const conceptIds = concepts.map((c) => c.conceptId);
    const skills = conceptIds.length
      ? await this.prisma.ontologySkill.findMany({
          where: { conceptId: { in: conceptIds }, status: 'active' },
        })
      : [];
    const skillIds = skills.map((s) => s.skillId);
    const skillMisc = skillIds.length
      ? await this.prisma.ontologySkillMisconception.findMany({
          where: { skillId: { in: skillIds } },
        })
      : [];
    const skillStrength = skillIds.length
      ? await this.prisma.ontologySkillStrength.findMany({
          where: { skillId: { in: skillIds } },
        })
      : [];
    const miscIds = [...new Set(skillMisc.map((m) => m.misconceptionId))];
    const strengthIds = [...new Set(skillStrength.map((s) => s.strengthId))];
    const misconceptions = miscIds.length
      ? await this.prisma.ontologyMisconception.findMany({
          where: { misconceptionId: { in: miscIds }, status: 'active' },
        })
      : [];
    // Also include misconceptions first-seen in this chapter
    const chapterMisc = await this.prisma.ontologyMisconception.findMany({
      where: {
        status: 'active',
        firstSeenChapters: { contains: chapterCode },
      },
      take: 200,
    });
    const miscMap = new Map(misconceptions.map((m) => [m.misconceptionId, m]));
    for (const m of chapterMisc) miscMap.set(m.misconceptionId, m);

    const strengths = strengthIds.length
      ? await this.prisma.ontologyStrength.findMany({
          where: { strengthId: { in: strengthIds }, status: 'active' },
        })
      : [];

    return {
      chapterCode,
      poolScope: 'chapter',
      resolveStatus: 'ok',
      concepts: concepts.map((c) => ({
        conceptId: c.conceptId,
        conceptCode: c.conceptCode,
        conceptName: c.conceptName,
        description: c.description,
        importanceWeight: c.importanceWeight,
        aliases: c.aliases,
      })),
      skills: skills.map((s) => ({
        skillId: s.skillId,
        skillCode: s.skillCode,
        skillName: s.skillName,
        conceptId: s.conceptId,
        learningOutcomeText: s.learningOutcomeText,
      })),
      misconceptions: [...miscMap.values()].map((m) => ({
        misconceptionId: m.misconceptionId,
        misconceptionCode: m.misconceptionCode,
        label: m.label,
        description: m.description,
        mapsToErrorCode: m.mapsToErrorCode,
        aliases: m.aliases,
        embeddingText: m.embeddingText,
      })),
      strengths: strengths.map((s) => ({
        strengthId: s.strengthId,
        strengthCode: s.strengthCode,
        label: s.label,
        description: s.description,
        embeddingText: s.embeddingText,
      })),
      skillMisc: skillMisc.map((x) => ({
        skillId: x.skillId,
        misconceptionId: x.misconceptionId,
      })),
      skillStrength: skillStrength.map((x) => ({
        skillId: x.skillId,
        strengthId: x.strengthId,
      })),
    };
  }

  private async loadClassPool(
    grade: number | null,
    ncertClass: string | null,
  ): Promise<OntologyPool> {
    const chapters = await this.prisma.ontologyChapter.findMany({
      where: {
        subject: DEFAULT_CATALOG_SUBJECT,
        OR: [
          ...(grade != null ? [{ grade }] : []),
          ...(ncertClass ? [{ ncertClass }] : []),
        ],
      },
      select: { chapterCode: true },
    });
    const codes = chapters.map((c) => c.chapterCode);
    if (!codes.length && grade == null && !ncertClass) {
      // last resort: all active concepts (bounded)
      const concepts = await this.prisma.ontologyConcept.findMany({
        where: { status: 'active' },
        take: 80,
      });
      return this.poolFromConcepts(concepts, 'class');
    }
    const concepts = await this.prisma.ontologyConcept.findMany({
      where: { chapterCode: { in: codes }, status: 'active' },
      take: 120,
    });
    return this.poolFromConcepts(concepts, 'class');
  }

  private async poolFromConcepts(
    concepts: Array<{
      conceptId: string;
      conceptCode: string;
      conceptName: string;
      description: string | null;
      importanceWeight: number | null;
      aliases: string | null;
    }>,
    scope: 'class',
  ): Promise<OntologyPool> {
    const conceptIds = concepts.map((c) => c.conceptId);
    const skills = conceptIds.length
      ? await this.prisma.ontologySkill.findMany({
          where: { conceptId: { in: conceptIds }, status: 'active' },
          take: 400,
        })
      : [];
    const skillIds = skills.map((s) => s.skillId);
    const skillMisc = skillIds.length
      ? await this.prisma.ontologySkillMisconception.findMany({
          where: { skillId: { in: skillIds } },
          take: 2000,
        })
      : [];
    const skillStrength = skillIds.length
      ? await this.prisma.ontologySkillStrength.findMany({
          where: { skillId: { in: skillIds } },
          take: 2000,
        })
      : [];
    const miscIds = [...new Set(skillMisc.map((m) => m.misconceptionId))];
    const strengthIds = [...new Set(skillStrength.map((s) => s.strengthId))];
    const misconceptions = miscIds.length
      ? await this.prisma.ontologyMisconception.findMany({
          where: { misconceptionId: { in: miscIds }, status: 'active' },
        })
      : [];
    const strengths = strengthIds.length
      ? await this.prisma.ontologyStrength.findMany({
          where: { strengthId: { in: strengthIds }, status: 'active' },
        })
      : [];

    return {
      chapterCode: null,
      poolScope: scope,
      // Class pools are unused by loadPool; kept for tooling. Not mastery-eligible.
      resolveStatus: 'unresolved',
      concepts: concepts.map((c) => ({
        conceptId: c.conceptId,
        conceptCode: c.conceptCode,
        conceptName: c.conceptName,
        description: c.description,
        importanceWeight: c.importanceWeight,
        aliases: c.aliases,
      })),
      skills: skills.map((s) => ({
        skillId: s.skillId,
        skillCode: s.skillCode,
        skillName: s.skillName,
        conceptId: s.conceptId,
        learningOutcomeText: s.learningOutcomeText,
      })),
      misconceptions: misconceptions.map((m) => ({
        misconceptionId: m.misconceptionId,
        misconceptionCode: m.misconceptionCode,
        label: m.label,
        description: m.description,
        mapsToErrorCode: m.mapsToErrorCode,
        aliases: m.aliases,
        embeddingText: m.embeddingText,
      })),
      strengths: strengths.map((s) => ({
        strengthId: s.strengthId,
        strengthCode: s.strengthCode,
        label: s.label,
        description: s.description,
        embeddingText: s.embeddingText,
      })),
      skillMisc: skillMisc.map((x) => ({
        skillId: x.skillId,
        misconceptionId: x.misconceptionId,
      })),
      skillStrength: skillStrength.map((x) => ({
        skillId: x.skillId,
        strengthId: x.strengthId,
      })),
    };
  }
}
