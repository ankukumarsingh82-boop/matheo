import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

@Injectable()
export class CognitiveProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async getStudentCognitiveProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, gradeLevel: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const [concepts, skills, misconceptions, strengths, recentDeltas, pendingReviews] =
      await Promise.all([
        this.prisma.studentConceptMastery.findMany({
          where: { userId },
          include: { concept: true },
          orderBy: { mastery: 'asc' },
        }),
        this.prisma.studentSkillMastery.findMany({
          where: { userId },
          include: { skill: true },
          orderBy: { mastery: 'asc' },
          take: 40,
        }),
        this.prisma.studentMisconceptionState.findMany({
          where: { userId },
          include: { misconception: true },
          orderBy: { activation: 'desc' },
          take: 30,
        }),
        this.prisma.studentStrengthState.findMany({
          where: { userId },
          include: { strength: true },
          orderBy: { activation: 'desc' },
          take: 30,
        }),
        this.prisma.studentBucketDelta.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 40,
        }),
        this.prisma.ontologyTagReview.count({
          where: { userId, status: 'PENDING' },
        }),
      ]);

    const linkIds = [...new Set(recentDeltas.flatMap((d) => d.evidenceLinkIds))];
    const links = linkIds.length
      ? await this.prisma.studentOntologyEvidenceLink.findMany({
          where: { id: { in: linkIds } },
        })
      : [];
    const linksById = new Map(links.map((l) => [l.id, l]));

    const seoIds = [...new Set(links.flatMap((l) => l.seoIds))];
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
            attemptId: true,
          },
        })
      : [];
    const seoById = new Map(seoRows.map((s) => [s.id, s]));

    return {
      userId: user.id,
      name: user.name,
      gradeLevel: user.gradeLevel,
      profileVersion: 'ontology-cognitive@1',
      fusedAt: new Date().toISOString(),
      pendingReviewCount: pendingReviews,
      concepts: concepts.map((c) => ({
        conceptId: c.conceptId,
        conceptCode: c.concept.conceptCode,
        name: c.concept.conceptName,
        mastery: c.mastery,
        confidence: c.confidence,
        evidenceCount: c.evidenceCount,
        supportCount: c.supportCount,
        refuteCount: c.refuteCount,
        lastReason: c.lastReason,
        updatedAt: c.updatedAt,
      })),
      skills: skills.map((s) => ({
        skillId: s.skillId,
        skillCode: s.skill.skillCode,
        name: s.skill.skillName,
        conceptId: s.skill.conceptId,
        mastery: s.mastery,
        confidence: s.confidence,
        evidenceCount: s.evidenceCount,
        lastReason: s.lastReason,
        updatedAt: s.updatedAt,
      })),
      misconceptions: misconceptions.map((m) => ({
        misconceptionId: m.misconceptionId,
        misconceptionCode: m.misconception.misconceptionCode,
        label: m.misconception.label,
        activation: m.activation,
        status: m.status,
        evidenceCount: m.evidenceCount,
        lastReason: m.lastReason,
        updatedAt: m.updatedAt,
      })),
      strengths: strengths.map((s) => ({
        strengthId: s.strengthId,
        strengthCode: s.strength.strengthCode,
        label: s.strength.label,
        activation: s.activation,
        evidenceCount: s.evidenceCount,
        lastReason: s.lastReason,
        updatedAt: s.updatedAt,
      })),
      recentDeltas: recentDeltas.map((d) => ({
        id: d.id,
        bucketType: d.bucketType,
        bucketId: d.bucketId,
        beforeValue: d.beforeValue,
        afterValue: d.afterValue,
        delta: d.delta,
        reasonCode: d.reasonCode,
        reasonText: d.reasonText,
        description: d.description,
        difficulty: d.difficulty,
        bloomLevel: d.bloomLevel,
        attemptId: d.attemptId,
        submissionId: d.submissionId,
        createdAt: d.createdAt,
        evidence: d.evidenceLinkIds.map((lid) => {
          const link = linksById.get(lid);
          return {
            linkId: lid,
            polarity: link?.polarity ?? null,
            confidence: link?.confidence ?? null,
            seo: (link?.seoIds ?? []).map((sid) => seoById.get(sid) ?? { id: sid }),
          };
        }),
      })),
    };
  }

  async listPendingReviews(limit = 50) {
    return this.prisma.ontologyTagReview.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}
