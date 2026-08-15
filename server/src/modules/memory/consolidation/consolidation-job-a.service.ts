import { Injectable, Logger } from '@nestjs/common';
import { ConsolidationPatternType } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { OntologyCatalogService } from '../../cognitive/ontology-catalog.service';
import { CONSOLIDATION_EPISODE_THRESHOLD } from './consolidation.constants';
import { buildPatternKey, clamp01, mergeUniqueIds } from './pattern-key.util';

export type JobAAttemptInput = {
  attemptId: string;
  errorCodes: string[];
  questionNumber?: string;
};

@Injectable()
export class ConsolidationJobAService {
  private readonly logger = new Logger(ConsolidationJobAService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: OntologyCatalogService,
  ) {}

  async resolveChapterCode(
    chapterLabel: string | null | undefined,
    grade: number | null | undefined,
  ): Promise<string | null> {
    return this.catalog.resolveChapterCode(chapterLabel, grade);
  }

  /**
   * Chapter-scoped prior error codes for behavioral.error_repeated.
   * Prefers metadata.chapter_code; falls back to metadata.chapter title.
   */
  async loadChapterPriorErrorCodes(input: {
    userId: string;
    chapterLabel?: string | null;
    chapterCode?: string | null;
    excludeSubmissionId: string;
  }): Promise<string[]> {
    const attemptIds = await this.findChapterAttemptIds({
      userId: input.userId,
      chapterCode: input.chapterCode ?? null,
      chapterLabel: input.chapterLabel ?? null,
      excludeSubmissionId: input.excludeSubmissionId,
      excludeAttemptId: null,
    });
    if (!attemptIds.length) return [];

    const errorRows = await this.prisma.studentEvidenceObservation.findMany({
      where: {
        attemptId: { in: attemptIds },
        family: 'misconception',
        dimension: 'error_code',
      },
      select: { value: true },
      take: 500,
    });
    return [...new Set(errorRows.map((r) => r.value.trim().toUpperCase()).filter(Boolean))];
  }

  /**
   * After a submission is captured: upsert repeated_misconception patterns,
   * bump cursor by attempt count (once per submission+chapter), return whether Job B should run.
   *
   * Prefer `chapterCode` (per-question resolve). `chapterLabel` is fallback resolve only.
   */
  async processSubmission(input: {
    userId: string;
    submissionId: string;
    chapterCode?: string | null;
    chapterLabel?: string | null;
    grade?: number | null;
    attempts: JobAAttemptInput[];
  }): Promise<{
    chapterCode: string | null;
    patternsUpserted: number;
    episodesSinceLastScan: number;
    shouldRunJobB: boolean;
  }> {
    const chapterCode =
      (input.chapterCode ?? '').trim() ||
      (await this.resolveChapterCode(input.chapterLabel, input.grade));
    if (!chapterCode) {
      this.logger.debug(
        `Job A skip: unresolved chapter code/label=${input.chapterCode ?? input.chapterLabel ?? '(none)'} submission=${input.submissionId}`,
      );
      return {
        chapterCode: null,
        patternsUpserted: 0,
        episodesSinceLastScan: 0,
        shouldRunJobB: false,
      };
    }

    const chapterMeta = await this.prisma.ontologyChapter.findUnique({
      where: { chapterCode },
      select: { titleEn: true },
    });
    const chapterLabel = input.chapterLabel?.trim() || chapterMeta?.titleEn || null;

    let patternsUpserted = 0;
    for (const attempt of input.attempts) {
      const codes = [...new Set(attempt.errorCodes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
      for (const code of codes) {
        const changed = await this.upsertRepeatedMisconception({
          userId: input.userId,
          chapterCode,
          chapterLabel,
          misconceptionCode: code,
          currentAttemptId: attempt.attemptId,
        });
        if (changed) patternsUpserted++;
      }
    }

    const cursor = await this.bumpCursor({
      userId: input.userId,
      chapterCode,
      submissionId: input.submissionId,
      episodeCount: input.attempts.length,
    });

    return {
      chapterCode,
      patternsUpserted,
      episodesSinceLastScan: cursor.episodesSinceLastScan,
      shouldRunJobB: cursor.episodesSinceLastScan >= CONSOLIDATION_EPISODE_THRESHOLD,
    };
  }

  private async upsertRepeatedMisconception(input: {
    userId: string;
    chapterCode: string;
    chapterLabel: string | null;
    misconceptionCode: string;
    currentAttemptId: string;
  }): Promise<boolean> {
    // Prior attempts in this chapter that carried the same error code (via SEO).
    const prior = await this.findChapterAttemptsWithErrorCode({
      userId: input.userId,
      chapterCode: input.chapterCode,
      chapterLabel: input.chapterLabel,
      misconceptionCode: input.misconceptionCode,
      excludeAttemptId: input.currentAttemptId,
    });
    if (!prior.attemptIds.length) return false;

    const sourceEpisodeIds = mergeUniqueIds(prior.attemptIds, [input.currentAttemptId]);
    const occurrenceCount = sourceEpisodeIds.length;
    const patternKey = buildPatternKey(ConsolidationPatternType.repeated_misconception, [
      input.misconceptionCode,
    ]);
    const confidence = clamp01(0.55 + 0.1 * Math.min(occurrenceCount - 1, 4));

    const existing = await this.prisma.studentConsolidatedPattern.findUnique({
      where: {
        userId_chapterCode_patternKey: {
          userId: input.userId,
          chapterCode: input.chapterCode,
          patternKey,
        },
      },
    });

    const next = await this.prisma.studentConsolidatedPattern.upsert({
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
        patternType: ConsolidationPatternType.repeated_misconception,
        patternKey,
        relatedIds: [input.misconceptionCode],
        occurrenceCount,
        confidence,
        sourceEpisodeIds,
        sourceSeoIds: prior.seoIds,
        windowStart: prior.windowStart,
        windowEnd: new Date(),
      },
      update: {
        occurrenceCount,
        confidence,
        sourceEpisodeIds,
        sourceSeoIds: mergeUniqueIds(existing?.sourceSeoIds, prior.seoIds),
        windowStart: existing?.windowStart ?? prior.windowStart,
        windowEnd: new Date(),
      },
    });

    return (
      !existing ||
      existing.occurrenceCount !== next.occurrenceCount ||
      existing.confidence !== next.confidence ||
      existing.sourceEpisodeIds.length !== next.sourceEpisodeIds.length
    );
  }

  private async findChapterAttemptIds(input: {
    userId: string;
    chapterCode: string | null;
    chapterLabel: string | null;
    excludeSubmissionId?: string | null;
    excludeAttemptId?: string | null;
  }): Promise<string[]> {
    const or: Array<{ dimension: string; value: string }> = [];
    if (input.chapterCode?.trim()) {
      or.push({ dimension: 'chapter_code', value: input.chapterCode.trim() });
    }
    if (input.chapterLabel?.trim()) {
      or.push({ dimension: 'chapter', value: input.chapterLabel.trim() });
    }
    if (!or.length) return [];

    const notFilters = [
      ...(input.excludeSubmissionId
        ? [{ submissionId: input.excludeSubmissionId }]
        : []),
      ...(input.excludeAttemptId ? [{ attemptId: input.excludeAttemptId }] : []),
    ];
    const chapterRows = await this.prisma.studentEvidenceObservation.findMany({
      where: {
        userId: input.userId,
        family: 'metadata',
        OR: or,
        ...(notFilters.length ? { NOT: notFilters } : {}),
      },
      select: { attemptId: true },
      take: 500,
    });
    return [...new Set(chapterRows.map((r) => r.attemptId))];
  }

  private async findChapterAttemptsWithErrorCode(input: {
    userId: string;
    chapterCode: string;
    chapterLabel: string | null;
    misconceptionCode: string;
    excludeAttemptId: string;
  }): Promise<{ attemptIds: string[]; seoIds: string[]; windowStart: Date | null }> {
    const chapterAttemptIds = await this.findChapterAttemptIds({
      userId: input.userId,
      chapterCode: input.chapterCode,
      chapterLabel: input.chapterLabel,
      excludeAttemptId: input.excludeAttemptId,
    });
    if (!chapterAttemptIds.length) {
      return { attemptIds: [], seoIds: [], windowStart: null };
    }

    const errorRows = await this.prisma.studentEvidenceObservation.findMany({
      where: {
        attemptId: { in: chapterAttemptIds },
        family: 'misconception',
        dimension: 'error_code',
        value: { equals: input.misconceptionCode, mode: 'insensitive' },
      },
      select: { id: true, attemptId: true, createdAt: true },
      take: 500,
    });

    const attemptIds = [...new Set(errorRows.map((r) => r.attemptId))];
    const seoIds = errorRows.map((r) => r.id);
    const windowStart =
      errorRows.reduce<Date | null>((min, r) => {
        if (!min || r.createdAt < min) return r.createdAt;
        return min;
      }, null) ?? null;

    return { attemptIds, seoIds, windowStart };
  }

  private async bumpCursor(input: {
    userId: string;
    chapterCode: string;
    submissionId: string;
    episodeCount: number;
  }) {
    const existing = await this.prisma.consolidationCursor.findUnique({
      where: {
        userId_chapterCode: {
          userId: input.userId,
          chapterCode: input.chapterCode,
        },
      },
    });

    if (existing?.lastCountedSubmissionId === input.submissionId) {
      return existing;
    }

    const add = Math.max(0, input.episodeCount);
    return this.prisma.consolidationCursor.upsert({
      where: {
        userId_chapterCode: {
          userId: input.userId,
          chapterCode: input.chapterCode,
        },
      },
      create: {
        userId: input.userId,
        chapterCode: input.chapterCode,
        episodesSinceLastScan: add,
        lastEpisodeAt: new Date(),
        lastCountedSubmissionId: input.submissionId,
      },
      update: {
        episodesSinceLastScan: { increment: add },
        lastEpisodeAt: new Date(),
        lastCountedSubmissionId: input.submissionId,
      },
    });
  }
}
