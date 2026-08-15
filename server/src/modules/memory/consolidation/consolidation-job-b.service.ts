import { Injectable, Logger } from '@nestjs/common';
import { ConsolidationPatternType, OntologyBucketType, OntologyEvidencePolarity } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import {
  CONSOLIDATION_EPISODE_THRESHOLD,
  CONSOLIDATION_LOOKBACK_DAYS,
} from './consolidation.constants';
import { buildPatternKey, clamp01, mergeUniqueIds } from './pattern-key.util';
import { Tier2NarrativeService } from './tier2-narrative.service';

type Episode = {
  attemptId: string;
  submissionId: string | null;
  questionNumber: string | null;
  createdAt: Date;
  errorCodes: string[];
  seoIds: string[];
};

@Injectable()
export class ConsolidationJobBService {
  private readonly logger = new Logger(ConsolidationJobBService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tier2: Tier2NarrativeService,
  ) {}

  async runDueCursors(limit = 50): Promise<number> {
    const due = await this.prisma.consolidationCursor.findMany({
      where: { episodesSinceLastScan: { gte: CONSOLIDATION_EPISODE_THRESHOLD } },
      take: limit,
      orderBy: { episodesSinceLastScan: 'desc' },
    });
    let ran = 0;
    for (const c of due) {
      await this.scanStudentChapter({ userId: c.userId, chapterCode: c.chapterCode });
      ran++;
    }
    return ran;
  }

  async scanStudentChapter(input: {
    userId: string;
    chapterCode: string;
    chapterLabel?: string | null;
  }): Promise<{ patternsChanged: boolean; patternsUpserted: number }> {
    const cursor = await this.prisma.consolidationCursor.findUnique({
      where: {
        userId_chapterCode: {
          userId: input.userId,
          chapterCode: input.chapterCode,
        },
      },
    });

    const lookbackStart = new Date(
      Date.now() - CONSOLIDATION_LOOKBACK_DAYS * 24 * 60 * 60 * 1000,
    );
    const windowStart =
      cursor?.lastScanAt && cursor.lastScanAt > lookbackStart ? cursor.lastScanAt : lookbackStart;

    const episodes = await this.loadChapterEpisodes({
      userId: input.userId,
      chapterCode: input.chapterCode,
      chapterLabel: input.chapterLabel,
      windowStart,
    });

    let patternsUpserted = 0;
    let patternsChanged = false;

    const detectors = [
      () => this.detectCoOccurrence(input.userId, input.chapterCode, episodes),
      () => this.detectStreak(input.userId, input.chapterCode, episodes),
      () => this.detectPositionEffect(input.userId, input.chapterCode, episodes),
      () => this.detectConceptCorrelation(input.userId, input.chapterCode, episodes),
    ];

    for (const detect of detectors) {
      const results = await detect();
      for (const r of results) {
        patternsUpserted++;
        if (r.changed) patternsChanged = true;
      }
    }

    await this.prisma.consolidationCursor.upsert({
      where: {
        userId_chapterCode: {
          userId: input.userId,
          chapterCode: input.chapterCode,
        },
      },
      create: {
        userId: input.userId,
        chapterCode: input.chapterCode,
        episodesSinceLastScan: 0,
        lastScanAt: new Date(),
        lastEpisodeAt: episodes[episodes.length - 1]?.createdAt ?? new Date(),
      },
      update: {
        episodesSinceLastScan: 0,
        lastScanAt: new Date(),
      },
    });

    if (patternsChanged) {
      try {
        await this.tier2.regenerateChapterNote({
          userId: input.userId,
          chapterCode: input.chapterCode,
        });
      } catch (err) {
        this.logger.warn(
          `Tier2 narrative failed for ${input.userId}/${input.chapterCode}: ${(err as Error).message}`,
        );
      }
    }

    this.logger.log(
      `Job B ${input.userId}/${input.chapterCode}: episodes=${episodes.length} upserts=${patternsUpserted} changed=${patternsChanged}`,
    );

    return { patternsChanged, patternsUpserted };
  }

  private async loadChapterEpisodes(input: {
    userId: string;
    chapterCode: string;
    chapterLabel?: string | null;
    windowStart: Date;
  }): Promise<Episode[]> {
    // Prefer metadata.chapter_code; then chapter title; then ontology concept links.
    let attemptIds: string[] = [];

    const codeRows = await this.prisma.studentEvidenceObservation.findMany({
      where: {
        userId: input.userId,
        family: 'metadata',
        dimension: 'chapter_code',
        value: input.chapterCode,
        createdAt: { gte: input.windowStart },
      },
      select: { attemptId: true },
      take: 1000,
    });
    attemptIds = [...new Set(codeRows.map((r) => r.attemptId))];

    if (!attemptIds.length && input.chapterLabel?.trim()) {
      const rows = await this.prisma.studentEvidenceObservation.findMany({
        where: {
          userId: input.userId,
          family: 'metadata',
          dimension: 'chapter',
          value: input.chapterLabel.trim(),
          createdAt: { gte: input.windowStart },
        },
        select: { attemptId: true },
        take: 1000,
      });
      attemptIds = [...new Set(rows.map((r) => r.attemptId))];
    }

    if (!attemptIds.length) {
      const concepts = await this.prisma.ontologyConcept.findMany({
        where: { chapterCode: input.chapterCode, status: 'active' },
        select: { conceptId: true },
      });
      const conceptIds = concepts.map((c) => c.conceptId);
      if (conceptIds.length) {
        const links = await this.prisma.studentOntologyEvidenceLink.findMany({
          where: {
            userId: input.userId,
            conceptId: { in: conceptIds },
            createdAt: { gte: input.windowStart },
            attemptId: { not: null },
          },
          select: { attemptId: true },
          take: 1000,
        });
        attemptIds = [...new Set(links.map((l) => l.attemptId!).filter(Boolean))];
      }
    }

    if (!attemptIds.length) return [];

    const attempts = await this.prisma.attempt.findMany({
      where: { id: { in: attemptIds } },
      select: {
        id: true,
        assignmentSubmissionId: true,
        worksheetQuestionId: true,
        createdAt: true,
        errorCodes: true,
        worksheetQuestion: { select: { position: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const seoRows = await this.prisma.studentEvidenceObservation.findMany({
      where: {
        attemptId: { in: attemptIds },
        OR: [
          { family: 'misconception', dimension: 'error_code' },
          { family: 'metadata', dimension: 'chapter' },
        ],
      },
      select: { id: true, attemptId: true, family: true, dimension: true, value: true },
    });

    const byAttempt = new Map<string, { errorCodes: string[]; seoIds: string[] }>();
    for (const r of seoRows) {
      const cur = byAttempt.get(r.attemptId) ?? { errorCodes: [], seoIds: [] };
      if (r.family === 'misconception' && r.dimension === 'error_code') {
        cur.errorCodes.push(r.value.trim().toUpperCase());
        cur.seoIds.push(r.id);
      }
      byAttempt.set(r.attemptId, cur);
    }

    return attempts.map((a) => {
      const seo = byAttempt.get(a.id);
      const fromAttempt = (a.errorCodes ?? []).map((c) => String(c).toUpperCase());
      return {
        attemptId: a.id,
        submissionId: a.assignmentSubmissionId,
        questionNumber:
          a.worksheetQuestion != null ? String(a.worksheetQuestion.position + 1) : null,
        createdAt: a.createdAt,
        errorCodes: [...new Set([...(seo?.errorCodes ?? []), ...fromAttempt])],
        seoIds: seo?.seoIds ?? [],
      };
    });
  }

  private async upsertPattern(input: {
    userId: string;
    chapterCode: string;
    patternType: ConsolidationPatternType;
    relatedIds: string[];
    occurrenceCount: number;
    confidence: number;
    sourceEpisodeIds: string[];
    sourceSeoIds?: string[];
    conceptScope?: string[];
    windowStart?: Date | null;
    windowEnd?: Date | null;
  }): Promise<{ changed: boolean; id: string }> {
    const patternKey = buildPatternKey(input.patternType, input.relatedIds);
    const existing = await this.prisma.studentConsolidatedPattern.findUnique({
      where: {
        userId_chapterCode_patternKey: {
          userId: input.userId,
          chapterCode: input.chapterCode,
          patternKey,
        },
      },
    });

    const row = await this.prisma.studentConsolidatedPattern.upsert({
      where: {
        userId_chapterCode_patternKey: {
          userId: input.userId,
          chapterCode: input.chapterCode,
          patternKey,
        },
      },
      create: {
        userId: input.userId,
        chapterCode: input.chapterCode,
        patternType: input.patternType,
        patternKey,
        relatedIds: [...new Set(input.relatedIds)].sort(),
        conceptScope: input.conceptScope ?? [],
        occurrenceCount: input.occurrenceCount,
        confidence: clamp01(input.confidence),
        sourceEpisodeIds: input.sourceEpisodeIds,
        sourceSeoIds: input.sourceSeoIds ?? [],
        windowStart: input.windowStart ?? null,
        windowEnd: input.windowEnd ?? null,
      },
      update: {
        occurrenceCount: input.occurrenceCount,
        confidence: clamp01(input.confidence),
        sourceEpisodeIds: mergeUniqueIds(existing?.sourceEpisodeIds, input.sourceEpisodeIds),
        sourceSeoIds: mergeUniqueIds(existing?.sourceSeoIds, input.sourceSeoIds),
        conceptScope: mergeUniqueIds(existing?.conceptScope, input.conceptScope),
        windowStart: existing?.windowStart ?? input.windowStart ?? null,
        windowEnd: input.windowEnd ?? new Date(),
      },
    });

    const changed =
      !existing ||
      existing.occurrenceCount !== row.occurrenceCount ||
      existing.confidence !== row.confidence ||
      existing.sourceEpisodeIds.length !== row.sourceEpisodeIds.length;

    return { changed, id: row.id };
  }

  private async detectCoOccurrence(
    userId: string,
    chapterCode: string,
    episodes: Episode[],
  ): Promise<Array<{ changed: boolean }>> {
    const pairCounts = new Map<string, { a: string; b: string; attempts: string[]; seo: string[] }>();
    for (const ep of episodes) {
      const codes = [...new Set(ep.errorCodes)].sort();
      for (let i = 0; i < codes.length; i++) {
        for (let j = i + 1; j < codes.length; j++) {
          const key = `${codes[i]}|${codes[j]}`;
          const cur = pairCounts.get(key) ?? {
            a: codes[i],
            b: codes[j],
            attempts: [],
            seo: [],
          };
          cur.attempts.push(ep.attemptId);
          cur.seo.push(...ep.seoIds);
          pairCounts.set(key, cur);
        }
      }
    }

    const out: Array<{ changed: boolean }> = [];
    for (const pair of pairCounts.values()) {
      const uniqueAttempts = [...new Set(pair.attempts)];
      if (uniqueAttempts.length < 2) continue;
      out.push(
        await this.upsertPattern({
          userId,
          chapterCode,
          patternType: ConsolidationPatternType.co_occurrence,
          relatedIds: [pair.a, pair.b],
          occurrenceCount: uniqueAttempts.length,
          confidence: clamp01(0.5 + 0.1 * uniqueAttempts.length),
          sourceEpisodeIds: uniqueAttempts,
          sourceSeoIds: [...new Set(pair.seo)],
          windowStart: episodes[0]?.createdAt,
          windowEnd: episodes[episodes.length - 1]?.createdAt,
        }),
      );
    }
    return out;
  }

  private async detectStreak(
    userId: string,
    chapterCode: string,
    episodes: Episode[],
  ): Promise<Array<{ changed: boolean }>> {
    const out: Array<{ changed: boolean }> = [];
    if (episodes.length < 3) return out;

    let bestCode = '';
    let bestAttempts: string[] = [];
    let runCode: string | null = null;
    let runAttempts: string[] = [];

    const flush = () => {
      if (runCode && runAttempts.length >= 3 && runAttempts.length > bestAttempts.length) {
        bestCode = runCode;
        bestAttempts = [...runAttempts];
      }
    };

    for (const ep of episodes) {
      const primary = ep.errorCodes[0] ?? null;
      if (!primary) {
        flush();
        runCode = null;
        runAttempts = [];
        continue;
      }
      if (primary === runCode) {
        runAttempts.push(ep.attemptId);
      } else {
        flush();
        runCode = primary;
        runAttempts = [ep.attemptId];
      }
    }
    flush();

    if (bestCode && bestAttempts.length >= 3) {
      out.push(
        await this.upsertPattern({
          userId,
          chapterCode,
          patternType: ConsolidationPatternType.streak,
          relatedIds: [bestCode],
          occurrenceCount: bestAttempts.length,
          confidence: clamp01(0.6 + 0.05 * bestAttempts.length),
          sourceEpisodeIds: bestAttempts,
          windowStart: episodes[0]?.createdAt,
          windowEnd: episodes[episodes.length - 1]?.createdAt,
        }),
      );
    }
    return out;
  }

  private async detectPositionEffect(
    userId: string,
    chapterCode: string,
    episodes: Episode[],
  ): Promise<Array<{ changed: boolean }>> {
    const withQ = episodes.filter((e) => e.questionNumber && e.errorCodes.length);
    if (withQ.length < 3) return [];

    const nums = withQ.map((e) => Number(e.questionNumber));
    const maxQ = Math.max(...nums);
    if (maxQ < 3) return [];
    const lateCut = Math.ceil((maxQ * 2) / 3);

    const late = withQ.filter((e) => Number(e.questionNumber) > lateCut);
    const early = withQ.filter((e) => Number(e.questionNumber) <= lateCut);
    if (late.length < 2) return [];
    if (late.length <= early.length) return [];

    return [
      await this.upsertPattern({
        userId,
        chapterCode,
        patternType: ConsolidationPatternType.position_effect,
        relatedIds: ['late_worksheet'],
        occurrenceCount: late.length,
        confidence: clamp01(0.45 + 0.05 * late.length),
        sourceEpisodeIds: late.map((e) => e.attemptId),
        windowStart: episodes[0]?.createdAt,
        windowEnd: episodes[episodes.length - 1]?.createdAt,
      }),
    ];
  }

  private async detectConceptCorrelation(
    userId: string,
    chapterCode: string,
    episodes: Episode[],
  ): Promise<Array<{ changed: boolean }>> {
    const attemptIds = episodes.map((e) => e.attemptId);
    if (attemptIds.length < 2) return [];

    const chapterConcepts = await this.prisma.ontologyConcept.findMany({
      where: { chapterCode, status: 'active' },
      select: { conceptId: true },
    });
    const conceptIds = new Set(chapterConcepts.map((c) => c.conceptId));
    if (!conceptIds.size) return [];

    const deltas = await this.prisma.studentBucketDelta.findMany({
      where: {
        userId,
        attemptId: { in: attemptIds },
        bucketType: OntologyBucketType.CONCEPT,
        delta: { lt: 0 },
      },
      select: { attemptId: true, bucketId: true },
    });

    const byAttempt = new Map<string, string[]>();
    for (const d of deltas) {
      if (!d.attemptId || !conceptIds.has(d.bucketId)) continue;
      const cur = byAttempt.get(d.attemptId) ?? [];
      cur.push(d.bucketId);
      byAttempt.set(d.attemptId, cur);
    }

    // Also include refute links if no deltas
    if (!byAttempt.size) {
      const links = await this.prisma.studentOntologyEvidenceLink.findMany({
        where: {
          userId,
          attemptId: { in: attemptIds },
          polarity: OntologyEvidencePolarity.refute,
          conceptId: { not: null },
          applied: true,
        },
        select: { attemptId: true, conceptId: true },
      });
      for (const l of links) {
        if (!l.attemptId || !l.conceptId || !conceptIds.has(l.conceptId)) continue;
        const cur = byAttempt.get(l.attemptId) ?? [];
        cur.push(l.conceptId);
        byAttempt.set(l.attemptId, cur);
      }
    }

    const pairCounts = new Map<string, { a: string; b: string; attempts: string[] }>();
    for (const [attemptId, concepts] of byAttempt) {
      const uniq = [...new Set(concepts)].sort();
      for (let i = 0; i < uniq.length; i++) {
        for (let j = i + 1; j < uniq.length; j++) {
          const key = `${uniq[i]}|${uniq[j]}`;
          const cur = pairCounts.get(key) ?? { a: uniq[i], b: uniq[j], attempts: [] };
          cur.attempts.push(attemptId);
          pairCounts.set(key, cur);
        }
      }
    }

    const out: Array<{ changed: boolean }> = [];
    for (const pair of pairCounts.values()) {
      const attempts = [...new Set(pair.attempts)];
      if (attempts.length < 2) continue;
      out.push(
        await this.upsertPattern({
          userId,
          chapterCode,
          patternType: ConsolidationPatternType.concept_correlation,
          relatedIds: [pair.a, pair.b],
          conceptScope: [pair.a, pair.b],
          occurrenceCount: attempts.length,
          confidence: clamp01(0.5 + 0.08 * attempts.length),
          sourceEpisodeIds: attempts,
          windowStart: episodes[0]?.createdAt,
          windowEnd: episodes[episodes.length - 1]?.createdAt,
        }),
      );
    }
    return out;
  }
}
