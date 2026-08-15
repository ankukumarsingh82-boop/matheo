import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OntologyBucketType, Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { PersonalizationContextService } from '../memory/consolidation/personalization-context.service';
import { WorkingMemoryJobAService } from '../memory/working-memory/working-memory-job-a.service';

const MASTERY_DEFAULT = 0.5;
const MASTERY_EPS = 0.001;

function isConceptDelta(row: { mastery: number; evidenceCount: number }): boolean {
  return Math.abs(row.mastery - MASTERY_DEFAULT) > MASTERY_EPS || row.evidenceCount > 0;
}

@Injectable()
export class AdminCognitiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personalization: PersonalizationContextService,
    private readonly workingMemory: WorkingMemoryJobAService,
  ) {}

  async listStudents(input: { q?: string; limit?: number }) {
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 500);
    const q = (input.q ?? '').trim();

    const [conceptUsers, miscUsers, strengthUsers, patternUsers, noteUsers] =
      await Promise.all([
        this.prisma.studentConceptMastery.findMany({
          where: {
            OR: [
              { mastery: { lt: MASTERY_DEFAULT - MASTERY_EPS } },
              { mastery: { gt: MASTERY_DEFAULT + MASTERY_EPS } },
              { evidenceCount: { gt: 0 } },
            ],
          },
          select: { userId: true, updatedAt: true },
        }),
        this.prisma.studentMisconceptionState.findMany({
          where: { activation: { gt: 0 } },
          select: { userId: true, updatedAt: true },
        }),
        this.prisma.studentStrengthState.findMany({
          where: { activation: { gt: 0 } },
          select: { userId: true, updatedAt: true },
        }),
        this.prisma.studentConsolidatedPattern.findMany({
          select: { userId: true, updatedAt: true },
        }),
        this.prisma.studentMemoryNote.findMany({
          where: { isCurrent: true },
          select: { userId: true, generatedAt: true },
        }),
      ]);

    const lastActivity = new Map<string, Date>();
    const touch = (userId: string, at: Date) => {
      const prev = lastActivity.get(userId);
      if (!prev || at > prev) lastActivity.set(userId, at);
    };
    for (const r of conceptUsers) touch(r.userId, r.updatedAt);
    for (const r of miscUsers) touch(r.userId, r.updatedAt);
    for (const r of strengthUsers) touch(r.userId, r.updatedAt);
    for (const r of patternUsers) touch(r.userId, r.updatedAt);
    for (const r of noteUsers) touch(r.userId, r.generatedAt);

    let userIds = [...lastActivity.keys()];
    if (!userIds.length) {
      return { items: [], total: 0 };
    }

    const users = await this.prisma.user.findMany({
      where: {
        id: { in: userIds },
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: { id: true, name: true, email: true, gradeLevel: true },
    });
    const allowed = new Set(users.map((u) => u.id));
    userIds = userIds.filter((id) => allowed.has(id));

    const conceptDeltaCounts = await this.countConceptDeltas(userIds);
    const miscCounts = await this.countActiveMiscs(userIds);
    const patternCounts = await this.countPatterns(userIds);

    const items = users
      .map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        gradeLevel: u.gradeLevel,
        conceptDeltaCount: conceptDeltaCounts.get(u.id) ?? 0,
        activeMisconceptionCount: miscCounts.get(u.id) ?? 0,
        patternCount: patternCounts.get(u.id) ?? 0,
        lastActivityAt: lastActivity.get(u.id)?.toISOString() ?? null,
      }))
      .sort((a, b) => {
        const ta = a.lastActivityAt ?? '';
        const tb = b.lastActivityAt ?? '';
        return tb.localeCompare(ta);
      })
      .slice(0, limit);

    return { items, total: items.length };
  }

  async getStudentSummary(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, gradeLevel: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const [conceptRows, miscCount, strengthCount, patternRows, noteRows, chapters] =
      await Promise.all([
        this.prisma.studentConceptMastery.findMany({
          where: { userId },
          include: { concept: { select: { chapterCode: true } } },
        }),
        this.prisma.studentMisconceptionState.count({
          where: { userId, activation: { gt: 0 } },
        }),
        this.prisma.studentStrengthState.count({
          where: { userId, activation: { gt: 0 } },
        }),
        this.prisma.studentConsolidatedPattern.findMany({
          where: { userId },
          select: { chapterCode: true, updatedAt: true },
        }),
        this.prisma.studentMemoryNote.findMany({
          where: { userId, isCurrent: true, tier: 'chapter' },
          select: { chapterCode: true },
        }),
        this.prisma.ontologyChapter.findMany({
          select: { chapterCode: true, titleEn: true, grade: true },
          orderBy: [{ grade: 'asc' }, { sortOrder: 'asc' }],
        }),
      ]);

    const touched = new Set<string>();
    for (const r of conceptRows) {
      if (isConceptDelta(r) && r.concept.chapterCode) touched.add(r.concept.chapterCode);
    }
    for (const r of patternRows) touched.add(r.chapterCode);
    for (const r of noteRows) {
      if (r.chapterCode) touched.add(r.chapterCode);
    }

    const chapterMeta = chapters.filter((c) => touched.has(c.chapterCode));
    const conceptDeltaCount = conceptRows.filter(isConceptDelta).length;

    return {
      user,
      conceptDeltaCount,
      activeMisconceptionCount: miscCount,
      activeStrengthCount: strengthCount,
      patternCount: patternRows.length,
      chapters: chapterMeta.map((c) => ({
        chapterCode: c.chapterCode,
        titleEn: c.titleEn,
        grade: c.grade,
      })),
    };
  }

  async getMastery(userId: string, chapterCode?: string | null) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const chapter = (chapterCode ?? '').trim() || null;
    let chapterConceptIds: string[] | null = null;
    let chapterMiscIds: Set<string> | null = null;
    let chapterStrengthIds: Set<string> | null = null;

    if (chapter) {
      const concepts = await this.prisma.ontologyConcept.findMany({
        where: { chapterCode: chapter, status: 'active' },
        select: { conceptId: true },
      });
      chapterConceptIds = concepts.map((c) => c.conceptId);
      const skills = chapterConceptIds.length
        ? await this.prisma.ontologySkill.findMany({
            where: { conceptId: { in: chapterConceptIds }, status: 'active' },
            select: { skillId: true },
          })
        : [];
      const skillIds = skills.map((s) => s.skillId);
      const [skillMisc, skillStrength] = await Promise.all([
        skillIds.length
          ? this.prisma.ontologySkillMisconception.findMany({
              where: { skillId: { in: skillIds } },
              select: { misconceptionId: true },
            })
          : Promise.resolve([]),
        skillIds.length
          ? this.prisma.ontologySkillStrength.findMany({
              where: { skillId: { in: skillIds } },
              select: { strengthId: true },
            })
          : Promise.resolve([]),
      ]);
      chapterMiscIds = new Set(skillMisc.map((m) => m.misconceptionId));
      chapterStrengthIds = new Set(skillStrength.map((s) => s.strengthId));

      // Also include miscs/strengths that appear on evidence links for chapter concepts.
      if (chapterConceptIds.length) {
        const links = await this.prisma.studentOntologyEvidenceLink.findMany({
          where: {
            userId,
            OR: [
              { conceptId: { in: chapterConceptIds } },
              { skillId: { in: skillIds } },
            ],
          },
          select: { misconceptionId: true, strengthId: true },
        });
        for (const l of links) {
          if (l.misconceptionId) chapterMiscIds.add(l.misconceptionId);
          if (l.strengthId) chapterStrengthIds.add(l.strengthId);
        }
      }
    }

    const [concepts, misconceptions, strengths] = await Promise.all([
      this.prisma.studentConceptMastery.findMany({
        where: {
          userId,
          ...(chapterConceptIds
            ? { conceptId: { in: chapterConceptIds.length ? chapterConceptIds : ['__none__'] } }
            : {}),
        },
        include: {
          concept: {
            select: {
              conceptId: true,
              conceptCode: true,
              conceptName: true,
              chapterCode: true,
            },
          },
        },
        orderBy: { mastery: 'asc' },
      }),
      this.prisma.studentMisconceptionState.findMany({
        where: {
          userId,
          activation: { gt: 0 },
          ...(chapterMiscIds
            ? {
                misconceptionId: {
                  in: chapterMiscIds.size ? [...chapterMiscIds] : ['__none__'],
                },
              }
            : {}),
        },
        include: {
          misconception: {
            select: {
              misconceptionId: true,
              misconceptionCode: true,
              label: true,
            },
          },
        },
        orderBy: { activation: 'desc' },
      }),
      this.prisma.studentStrengthState.findMany({
        where: {
          userId,
          activation: { gt: 0 },
          ...(chapterStrengthIds
            ? {
                strengthId: {
                  in: chapterStrengthIds.size ? [...chapterStrengthIds] : ['__none__'],
                },
              }
            : {}),
        },
        include: {
          strength: {
            select: { strengthId: true, strengthCode: true, label: true },
          },
        },
        orderBy: { activation: 'desc' },
      }),
    ]);

    return {
      chapterCode: chapter,
      concepts: concepts.filter(isConceptDelta).map((c) => ({
        bucketType: 'CONCEPT' as const,
        bucketId: c.conceptId,
        conceptCode: c.concept.conceptCode,
        name: c.concept.conceptName,
        chapterCode: c.concept.chapterCode,
        mastery: c.mastery,
        confidence: c.confidence,
        evidenceCount: c.evidenceCount,
        supportCount: c.supportCount,
        refuteCount: c.refuteCount,
        lastReason: c.lastReason,
        updatedAt: c.updatedAt,
      })),
      misconceptions: misconceptions.map((m) => ({
        bucketType: 'MISCONCEPTION' as const,
        bucketId: m.misconceptionId,
        code: m.misconception.misconceptionCode,
        label: m.misconception.label,
        activation: m.activation,
        status: m.status,
        evidenceCount: m.evidenceCount,
        lastReason: m.lastReason,
        updatedAt: m.updatedAt,
      })),
      strengths: strengths.map((s) => ({
        bucketType: 'STRENGTH' as const,
        bucketId: s.strengthId,
        code: s.strength.strengthCode,
        label: s.strength.label,
        activation: s.activation,
        evidenceCount: s.evidenceCount,
        lastReason: s.lastReason,
        updatedAt: s.updatedAt,
      })),
    };
  }

  async getEvidence(input: {
    userId: string;
    bucketType: string;
    bucketId: string;
    limit?: number;
  }) {
    const user = await this.prisma.user.findUnique({
      where: { id: input.userId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found');

    if (!input.bucketId?.trim()) {
      throw new BadRequestException('bucketId is required');
    }
    const bucketType = input.bucketType.toUpperCase() as OntologyBucketType;
    if (!Object.values(OntologyBucketType).includes(bucketType)) {
      throw new BadRequestException('Invalid bucketType');
    }
    const limit = Math.min(Math.max(input.limit ?? 40, 1), 100);

    const deltas = await this.prisma.studentBucketDelta.findMany({
      where: {
        userId: input.userId,
        bucketType,
        bucketId: input.bucketId,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    const linkIds = [...new Set(deltas.flatMap((d) => d.evidenceLinkIds))];
    const links = linkIds.length
      ? await this.prisma.studentOntologyEvidenceLink.findMany({
          where: { id: { in: linkIds } },
        })
      : [];
    const linksById = new Map(links.map((l) => [l.id, l]));

    // Also pull direct links for this bucket (even if no delta yet).
    const directLinkWhere: Prisma.StudentOntologyEvidenceLinkWhereInput = {
      userId: input.userId,
      ...(bucketType === OntologyBucketType.CONCEPT
        ? { conceptId: input.bucketId }
        : bucketType === OntologyBucketType.SKILL
          ? { skillId: input.bucketId }
          : bucketType === OntologyBucketType.MISCONCEPTION
            ? { misconceptionId: input.bucketId }
            : { strengthId: input.bucketId }),
    };
    const directLinks = await this.prisma.studentOntologyEvidenceLink.findMany({
      where: directLinkWhere,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    const allLinks = [...links, ...directLinks];
    const seoIds = [...new Set(allLinks.flatMap((l) => l.seoIds))];
    const seoRows = seoIds.length
      ? await this.prisma.studentEvidenceObservation.findMany({
          where: { id: { in: seoIds } },
          select: {
            id: true,
            family: true,
            dimension: true,
            value: true,
            confidence: true,
            score: true,
            rawNote: true,
            attemptId: true,
            createdAt: true,
          },
        })
      : [];
    const seoById = new Map(seoRows.map((s) => [s.id, s]));

    return {
      bucketType,
      bucketId: input.bucketId,
      deltas: deltas.map((d) => ({
        id: d.id,
        beforeValue: d.beforeValue,
        afterValue: d.afterValue,
        delta: d.delta,
        reasonCode: d.reasonCode,
        reasonText: d.reasonText,
        description: d.description,
        attemptId: d.attemptId,
        submissionId: d.submissionId,
        createdAt: d.createdAt,
        evidenceLinks: d.evidenceLinkIds.map((id) => {
          const link = linksById.get(id);
          if (!link) return { id };
          return {
            id: link.id,
            polarity: link.polarity,
            reasonCode: link.reasonCode,
            reasonText: link.reasonText,
            confidence: link.confidence,
            applied: link.applied,
            needsReview: link.needsReview,
            seo: link.seoIds.map((sid) => seoById.get(sid)).filter(Boolean),
          };
        }),
      })),
      links: directLinks.map((link) => ({
        id: link.id,
        polarity: link.polarity,
        reasonCode: link.reasonCode,
        reasonText: link.reasonText,
        confidence: link.confidence,
        applied: link.applied,
        needsReview: link.needsReview,
        attemptId: link.attemptId,
        submissionId: link.submissionId,
        createdAt: link.createdAt,
        seo: link.seoIds.map((sid) => seoById.get(sid)).filter(Boolean),
      })),
    };
  }

  async getMemory(userId: string, chapterCode?: string | null) {
    const [pack, wm] = await Promise.all([
      this.personalization.getPersonalizationContext({
        userId,
        chapterCode: chapterCode ?? null,
      }),
      this.workingMemory.getState(userId),
    ]);
    return {
      ...pack,
      workingMemory: wm,
    };
  }

  async getWorkingMemory(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return this.workingMemory.getState(userId);
  }

  private async countConceptDeltas(userIds: string[]): Promise<Map<string, number>> {
    if (!userIds.length) return new Map();
    const rows = await this.prisma.studentConceptMastery.findMany({
      where: {
        userId: { in: userIds },
        OR: [
          { mastery: { lt: MASTERY_DEFAULT - MASTERY_EPS } },
          { mastery: { gt: MASTERY_DEFAULT + MASTERY_EPS } },
          { evidenceCount: { gt: 0 } },
        ],
      },
      select: { userId: true },
    });
    const map = new Map<string, number>();
    for (const r of rows) map.set(r.userId, (map.get(r.userId) ?? 0) + 1);
    return map;
  }

  private async countActiveMiscs(userIds: string[]): Promise<Map<string, number>> {
    if (!userIds.length) return new Map();
    const rows = await this.prisma.studentMisconceptionState.findMany({
      where: { userId: { in: userIds }, activation: { gt: 0 } },
      select: { userId: true },
    });
    const map = new Map<string, number>();
    for (const r of rows) map.set(r.userId, (map.get(r.userId) ?? 0) + 1);
    return map;
  }

  private async countPatterns(userIds: string[]): Promise<Map<string, number>> {
    if (!userIds.length) return new Map();
    const rows = await this.prisma.studentConsolidatedPattern.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true },
    });
    const map = new Map<string, number>();
    for (const r of rows) map.set(r.userId, (map.get(r.userId) ?? 0) + 1);
    return map;
  }
}
