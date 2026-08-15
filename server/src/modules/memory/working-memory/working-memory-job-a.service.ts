import { Injectable, Logger } from '@nestjs/common';
import { OntologyBucketType, OntologyEvidencePolarity, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { applyWorkingMemorySignals } from './working-memory-updater';
import {
  WORKING_MEMORY_RELEVANT_SUBMISSIONS,
  WORKING_MEMORY_VERSION,
  emptyWorkingMemoryState,
  type WorkingMemorySignal,
  type WorkingMemoryState,
} from './working-memory.types';

export type WorkingMemoryChapterTouch = {
  chapterCode: string;
  chapterTitle: string | null;
  attemptIds: string[];
};

@Injectable()
export class WorkingMemoryJobAService {
  private readonly logger = new Logger(WorkingMemoryJobAService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getState(userId: string): Promise<{
    state: WorkingMemoryState;
    sourceSubmissionId: string | null;
    version: string;
    updatedAt: string | null;
  }> {
    const row = await this.prisma.studentWorkingMemory.findUnique({
      where: { userId },
    });
    if (!row) {
      return {
        state: emptyWorkingMemoryState(),
        sourceSubmissionId: null,
        version: WORKING_MEMORY_VERSION,
        updatedAt: null,
      };
    }
    return {
      state: (row.stateJson as WorkingMemoryState) ?? emptyWorkingMemoryState(),
      sourceSubmissionId: row.sourceSubmissionId,
      version: row.version,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /**
   * Deterministic Working Memory update after a homework submission.
   * Inputs: latest submission signals + recent relevant chapter submissions + existing WM + frequency patterns.
   */
  async processSubmission(input: {
    userId: string;
    submissionId: string;
    chapters: WorkingMemoryChapterTouch[];
  }): Promise<{ updated: boolean; itemCount: number }> {
    const touched = input.chapters.filter((c) => c.chapterCode && c.attemptIds.length);
    if (!touched.length) {
      return { updated: false, itemCount: 0 };
    }

    const chapterCodes = [...new Set(touched.map((c) => c.chapterCode))];
    const titles = new Map(
      touched.map((c) => [c.chapterCode, c.chapterTitle?.trim() || c.chapterCode]),
    );

    const chapterMeta = await this.prisma.ontologyChapter.findMany({
      where: { chapterCode: { in: chapterCodes } },
      select: { chapterCode: true, titleEn: true },
    });
    for (const ch of chapterMeta) {
      if (!titles.get(ch.chapterCode)) titles.set(ch.chapterCode, ch.titleEn);
    }

    const existing = await this.prisma.studentWorkingMemory.findUnique({
      where: { userId: input.userId },
    });
    const previous = (existing?.stateJson as WorkingMemoryState | null) ?? null;

    // Avoid double-counting: once WM exists, only apply *this* submission's signals.
    // If WM is empty, bootstrap from latest + last 3–5 relevant chapter submissions.
    const bootstrap = !previous;
    const relevantSubmissionIds = bootstrap
      ? await this.loadRelevantSubmissionIds({
          userId: input.userId,
          chapterCodes,
          excludeSubmissionId: input.submissionId,
          limit: WORKING_MEMORY_RELEVANT_SUBMISSIONS,
        })
      : [];

    const submissionIds = [...new Set([input.submissionId, ...relevantSubmissionIds])];

    const links = await this.prisma.studentOntologyEvidenceLink.findMany({
      where: {
        userId: input.userId,
        submissionId: { in: submissionIds },
        applied: true,
        OR: [
          { conceptId: { not: null } },
          { skillId: { not: null } },
          { misconceptionId: { not: null } },
          { strengthId: { not: null } },
        ],
      },
      select: {
        attemptId: true,
        submissionId: true,
        conceptId: true,
        skillId: true,
        misconceptionId: true,
        strengthId: true,
        polarity: true,
        createdAt: true,
      },
      take: 800,
    });

    // Map attempts → chapter via SEO chapter_code (current + relevant)
    const attemptIds = [
      ...new Set(links.map((l) => l.attemptId).filter((id): id is string => !!id)),
    ];
    const chapterByAttempt = await this.loadAttemptChapterCodes(attemptIds);

    // Prefer explicit chapter touches for current submission attempts
    for (const touch of touched) {
      for (const aid of touch.attemptIds) {
        chapterByAttempt.set(aid, touch.chapterCode);
      }
    }

    const labelMaps = await this.loadOntologyLabels(links);

    const patternBoostKeys = await this.loadPatternBoostKeys(input.userId, chapterCodes);

    const signals: WorkingMemorySignal[] = [];
    for (const link of links) {
      if (!link.attemptId || !link.submissionId) continue;
      const chapterCode = chapterByAttempt.get(link.attemptId);
      if (!chapterCode || !chapterCodes.includes(chapterCode)) continue;

      const polarity =
        link.polarity === OntologyEvidencePolarity.refute ? 'refute' : 'support';
      const chapterTitle = titles.get(chapterCode) ?? chapterCode;
      const observedAt = link.createdAt.toISOString();

      if (link.conceptId) {
        signals.push({
          chapterCode,
          chapterTitle,
          attemptId: link.attemptId,
          submissionId: link.submissionId,
          observedAt,
          polarity,
          targetType: 'concept',
          targetId: link.conceptId,
          label: labelMaps.concepts.get(link.conceptId) ?? link.conceptId,
          patternBoost: patternBoostKeys.has(`concept:${link.conceptId}`),
        });
      }
      if (link.skillId) {
        signals.push({
          chapterCode,
          chapterTitle,
          attemptId: link.attemptId,
          submissionId: link.submissionId,
          observedAt,
          polarity,
          targetType: 'skill',
          targetId: link.skillId,
          label: labelMaps.skills.get(link.skillId) ?? link.skillId,
        });
      }
      if (link.misconceptionId && polarity === 'refute') {
        signals.push({
          chapterCode,
          chapterTitle,
          attemptId: link.attemptId,
          submissionId: link.submissionId,
          observedAt,
          polarity: 'refute',
          targetType: 'misconception',
          targetId: link.misconceptionId,
          label: labelMaps.miscs.get(link.misconceptionId) ?? link.misconceptionId,
          patternBoost: patternBoostKeys.has(`misc:${link.misconceptionId}`),
        });
      }
      if (link.strengthId && polarity === 'support') {
        signals.push({
          chapterCode,
          chapterTitle,
          attemptId: link.attemptId,
          submissionId: link.submissionId,
          observedAt,
          polarity: 'support',
          targetType: 'strength',
          targetId: link.strengthId,
          label: labelMaps.strengths.get(link.strengthId) ?? link.strengthId,
        });
      }
    }

    // Also fold current-submission bucket deltas if links missed something
    const deltas = await this.prisma.studentBucketDelta.findMany({
      where: {
        userId: input.userId,
        submissionId: input.submissionId,
      },
      select: {
        attemptId: true,
        submissionId: true,
        bucketType: true,
        bucketId: true,
        delta: true,
        createdAt: true,
      },
      take: 200,
    });
    for (const d of deltas) {
      if (!d.attemptId) continue;
      const chapterCode = chapterByAttempt.get(d.attemptId);
      if (!chapterCode) continue;
      const polarity = d.delta < 0 ? 'refute' : 'support';
      const chapterTitle = titles.get(chapterCode) ?? chapterCode;
      if (d.bucketType === OntologyBucketType.CONCEPT) {
        signals.push({
          chapterCode,
          chapterTitle,
          attemptId: d.attemptId,
          submissionId: input.submissionId,
          observedAt: d.createdAt.toISOString(),
          polarity,
          targetType: 'concept',
          targetId: d.bucketId,
          label: labelMaps.concepts.get(d.bucketId) ?? d.bucketId,
        });
      } else if (d.bucketType === OntologyBucketType.MISCONCEPTION && polarity === 'refute') {
        signals.push({
          chapterCode,
          chapterTitle,
          attemptId: d.attemptId,
          submissionId: input.submissionId,
          observedAt: d.createdAt.toISOString(),
          polarity: 'refute',
          targetType: 'misconception',
          targetId: d.bucketId,
          label: labelMaps.miscs.get(d.bucketId) ?? d.bucketId,
          patternBoost: patternBoostKeys.has(`misc:${d.bucketId}`),
        });
      } else if (d.bucketType === OntologyBucketType.STRENGTH && polarity === 'support') {
        signals.push({
          chapterCode,
          chapterTitle,
          attemptId: d.attemptId,
          submissionId: input.submissionId,
          observedAt: d.createdAt.toISOString(),
          polarity: 'support',
          targetType: 'strength',
          targetId: d.bucketId,
          label: labelMaps.strengths.get(d.bucketId) ?? d.bucketId,
        });
      }
    }

    // Deduplicate identical signals (same attempt+target+polarity)
    const dedup = new Map<string, WorkingMemorySignal>();
    for (const s of signals) {
      const key = `${s.attemptId}|${s.targetType}|${s.targetId}|${s.polarity}`;
      if (!dedup.has(key)) dedup.set(key, s);
    }
    const uniqueSignals = [...dedup.values()];

    const nextState = applyWorkingMemorySignals(previous, uniqueSignals, new Date());

    await this.prisma.studentWorkingMemory.upsert({
      where: { userId: input.userId },
      create: {
        userId: input.userId,
        stateJson: nextState as unknown as Prisma.InputJsonValue,
        sourceSubmissionId: input.submissionId,
        version: WORKING_MEMORY_VERSION,
      },
      update: {
        stateJson: nextState as unknown as Prisma.InputJsonValue,
        sourceSubmissionId: input.submissionId,
        version: WORKING_MEMORY_VERSION,
      },
    });

    const itemCount =
      nextState.global.activePriorities.length + nextState.global.recentStrengths.length;
    this.logger.log(
      `Working Memory updated for ${input.userId}: signals=${uniqueSignals.length} items=${itemCount} submission=${input.submissionId}`,
    );
    return { updated: true, itemCount };
  }

  private async loadRelevantSubmissionIds(input: {
    userId: string;
    chapterCodes: string[];
    excludeSubmissionId: string;
    limit: number;
  }): Promise<string[]> {
    const rows = await this.prisma.studentEvidenceObservation.findMany({
      where: {
        userId: input.userId,
        family: 'metadata',
        dimension: 'chapter_code',
        value: { in: input.chapterCodes },
        NOT: { submissionId: input.excludeSubmissionId },
        submissionId: { not: null },
      },
      select: { submissionId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      if (!r.submissionId || seen.has(r.submissionId)) continue;
      seen.add(r.submissionId);
      ordered.push(r.submissionId);
      if (ordered.length >= input.limit) break;
    }
    return ordered;
  }

  private async loadAttemptChapterCodes(attemptIds: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (!attemptIds.length) return map;
    const rows = await this.prisma.studentEvidenceObservation.findMany({
      where: {
        attemptId: { in: attemptIds },
        family: 'metadata',
        dimension: 'chapter_code',
      },
      select: { attemptId: true, value: true },
      take: 2000,
    });
    for (const r of rows) {
      if (r.value?.trim()) map.set(r.attemptId, r.value.trim());
    }
    return map;
  }

  private async loadOntologyLabels(links: Array<{
    conceptId: string | null;
    skillId: string | null;
    misconceptionId: string | null;
    strengthId: string | null;
  }>) {
    const conceptIds = [...new Set(links.map((l) => l.conceptId).filter(Boolean))] as string[];
    const skillIds = [...new Set(links.map((l) => l.skillId).filter(Boolean))] as string[];
    const miscIds = [...new Set(links.map((l) => l.misconceptionId).filter(Boolean))] as string[];
    const strengthIds = [...new Set(links.map((l) => l.strengthId).filter(Boolean))] as string[];

    const [concepts, skills, miscs, strengths] = await Promise.all([
      conceptIds.length
        ? this.prisma.ontologyConcept.findMany({
            where: { conceptId: { in: conceptIds } },
            select: { conceptId: true, conceptName: true },
          })
        : Promise.resolve([]),
      skillIds.length
        ? this.prisma.ontologySkill.findMany({
            where: { skillId: { in: skillIds } },
            select: { skillId: true, skillName: true },
          })
        : Promise.resolve([]),
      miscIds.length
        ? this.prisma.ontologyMisconception.findMany({
            where: { misconceptionId: { in: miscIds } },
            select: { misconceptionId: true, label: true },
          })
        : Promise.resolve([]),
      strengthIds.length
        ? this.prisma.ontologyStrength.findMany({
            where: { strengthId: { in: strengthIds } },
            select: { strengthId: true, label: true },
          })
        : Promise.resolve([]),
    ]);

    return {
      concepts: new Map(concepts.map((c) => [c.conceptId, c.conceptName])),
      skills: new Map(skills.map((s) => [s.skillId, s.skillName])),
      miscs: new Map(miscs.map((m) => [m.misconceptionId, m.label])),
      strengths: new Map(strengths.map((s) => [s.strengthId, s.label])),
    };
  }

  private async loadPatternBoostKeys(
    userId: string,
    chapterCodes: string[],
  ): Promise<Set<string>> {
    const patterns = await this.prisma.studentConsolidatedPattern.findMany({
      where: {
        userId,
        chapterCode: { in: chapterCodes },
        occurrenceCount: { gte: 2 },
      },
      select: { patternType: true, relatedIds: true },
      take: 100,
    });
    const keys = new Set<string>();
    for (const p of patterns) {
      for (const id of p.relatedIds) {
        // error codes and concept IDs both appear; store both namespaces
        keys.add(`misc:${id}`);
        keys.add(`concept:${id}`);
      }
    }
    return keys;
  }
}
