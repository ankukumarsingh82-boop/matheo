import { Injectable, NotFoundException } from '@nestjs/common';
import { MemoryNoteTier } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { OntologyCatalogService } from '../../cognitive/ontology-catalog.service';
import { PERSONALIZATION_PACK_VERSION } from './consolidation.constants';

@Injectable()
export class PersonalizationContextService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: OntologyCatalogService,
  ) {}

  async getPersonalizationContext(input: {
    userId: string;
    chapterCode?: string | null;
    chapterLabel?: string | null;
    grade?: number | null;
  }) {
    const user = await this.prisma.user.findUnique({
      where: { id: input.userId },
      select: { id: true, name: true, gradeLevel: true },
    });
    if (!user) throw new NotFoundException('User not found');

    let chapterCode = (input.chapterCode ?? '').trim() || null;
    if (!chapterCode && input.chapterLabel) {
      chapterCode = await this.catalog.resolveChapterCode(input.chapterLabel, input.grade);
    }
    if (!chapterCode) {
      return {
        userId: user.id,
        name: user.name,
        chapterCode: null,
        tier1Note: null,
        tier2Note: null,
        patterns: [],
        semantic: { concepts: [], misconceptions: [], strengths: [] },
        cursor: null,
        packVersion: PERSONALIZATION_PACK_VERSION,
        unresolvedChapter: true,
      };
    }

    const [tier2, patterns, cursor, chapterConcepts] = await Promise.all([
      this.prisma.studentMemoryNote.findFirst({
        where: {
          userId: input.userId,
          tier: MemoryNoteTier.chapter,
          chapterCode,
          isCurrent: true,
        },
        orderBy: { generatedAt: 'desc' },
      }),
      this.prisma.studentConsolidatedPattern.findMany({
        where: { userId: input.userId, chapterCode },
        orderBy: [{ occurrenceCount: 'desc' }, { updatedAt: 'desc' }],
        take: 40,
      }),
      this.prisma.consolidationCursor.findUnique({
        where: {
          userId_chapterCode: { userId: input.userId, chapterCode },
        },
      }),
      this.prisma.ontologyConcept.findMany({
        where: { chapterCode, status: 'active' },
        select: { conceptId: true },
      }),
    ]);

    const conceptIds = chapterConcepts.map((c) => c.conceptId);
    const [concepts, misconceptions, strengths] = await Promise.all([
      conceptIds.length
        ? this.prisma.studentConceptMastery.findMany({
            where: { userId: input.userId, conceptId: { in: conceptIds } },
            include: { concept: true },
            orderBy: { mastery: 'asc' },
          })
        : Promise.resolve([]),
      this.prisma.studentMisconceptionState.findMany({
        where: { userId: input.userId },
        include: { misconception: true },
        orderBy: { activation: 'desc' },
        take: 20,
      }),
      this.prisma.studentStrengthState.findMany({
        where: { userId: input.userId },
        include: { strength: true },
        orderBy: { activation: 'desc' },
        take: 15,
      }),
    ]);

    return {
      userId: user.id,
      name: user.name,
      chapterCode,
      tier1Note: null,
      tier2Note: tier2
        ? {
            id: tier2.id,
            noteText: tier2.noteText,
            generatedAt: tier2.generatedAt,
            sourceConsolidationIds: tier2.sourceConsolidationIds,
          }
        : null,
      patterns: patterns.map((p) => ({
        id: p.id,
        patternType: p.patternType,
        relatedIds: p.relatedIds,
        occurrenceCount: p.occurrenceCount,
        confidence: p.confidence,
        sourceEpisodeIds: p.sourceEpisodeIds,
        updatedAt: p.updatedAt,
      })),
      semantic: {
        concepts: concepts.map((c) => ({
          conceptId: c.conceptId,
          conceptCode: c.concept.conceptCode,
          name: c.concept.conceptName,
          mastery: c.mastery,
          confidence: c.confidence,
        })),
        misconceptions: misconceptions.map((m) => ({
          misconceptionId: m.misconceptionId,
          code: m.misconception.misconceptionCode,
          label: m.misconception.label,
          activation: m.activation,
          status: m.status,
        })),
        strengths: strengths.map((s) => ({
          strengthId: s.strengthId,
          code: s.strength.strengthCode,
          label: s.strength.label,
          activation: s.activation,
        })),
      },
      cursor: cursor
        ? {
            episodesSinceLastScan: cursor.episodesSinceLastScan,
            lastScanAt: cursor.lastScanAt,
            lastEpisodeAt: cursor.lastEpisodeAt,
          }
        : null,
      packVersion: PERSONALIZATION_PACK_VERSION,
      unresolvedChapter: false,
    };
  }
}
