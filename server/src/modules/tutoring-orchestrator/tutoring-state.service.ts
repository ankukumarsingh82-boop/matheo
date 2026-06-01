import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorPatternStatus } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import {
  AbBucket,
  ActiveErrorPatternRow,
  OrchestratorTactic,
  RecentAttemptRow,
  ReviewQueueRow,
  TutoringStateSnapshot,
  WeakConceptRow,
} from './tutoring-state.types';

const PERSPECTIVES = ['공식 중심', '단계별', '시각화', '실생활 예시'] as const;
const DEFAULT_TACTIC: OrchestratorTactic = 'HINT';
const ORCHESTRATOR_DISABLED_REASON = 'Orchestrator disabled; using default guided hint path.';

export interface GetTutoringStateOpts {
  sessionId?: string;
  problemId?: string;
}

/**
 * Tutoring orchestrator policy — shared by study UI and agent personalization tool.
 *
 * Tactic priority (v1):
 *   1. ACTIVE error pattern with severity HIGH → REPAIR
 *   2. Recent session attempts mostly incorrect → HINT
 *   3. Problem-context mastery high → CHALLENGE
 *   4. Low evidence on ZPD concept → PROBE
 *   5. Hint overuse in recent attempts → META
 *   6. Default → HINT
 */
@Injectable()
export class TutoringStateService {
  private readonly logger = new Logger(TutoringStateService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async getState(userId: string, opts: GetTutoringStateOpts = {}): Promise<TutoringStateSnapshot> {
    const orchestratorEnabled = this.config.get<boolean>('agents.orchestratorEnabled') ?? true;
    const abBucket: AbBucket = this.resolveAbBucket(userId);

    const [weakRows, activePatterns, reviewQueue, catalogSize, recentAttempts, problemConceptIds] =
      await Promise.all([
        this.loadWeakConcepts(userId),
        this.loadActiveErrorPatterns(userId),
        this.loadReviewQueue(userId),
        this.prisma.problem.count(),
        this.loadRecentAttempts(userId, opts.sessionId),
        opts.problemId
          ? this.loadProblemConceptIds(opts.problemId)
          : Promise.resolve([] as string[]),
      ]);

    const zpd = weakRows[0] ?? null;
    const tactic = orchestratorEnabled
      ? this.selectTactic({
          weakRows,
          activePatterns,
          recentAttempts,
          problemConceptIds,
        })
      : DEFAULT_TACTIC;
    const maxHintLevel = this.maxHintForTactic(tactic);
    const perspective = this.perspectiveForTactic(tactic, userId);
    const reason = orchestratorEnabled
      ? this.buildReason(tactic, zpd, activePatterns, recentAttempts)
      : ORCHESTRATOR_DISABLED_REASON;
    const repairContent =
      orchestratorEnabled && tactic === 'REPAIR' && activePatterns[0]
        ? this.buildRepairContent(activePatterns[0], zpd)
        : null;

    if (opts.sessionId) {
      this.logger.log(
        `tutoring-state userId=${userId} sessionId=${opts.sessionId} tactic=${tactic}`,
      );
    }

    return {
      orchestratorEnabled,
      abBucket,
      tactic,
      perspective,
      maxHintLevel,
      reason,
      weakConcepts: weakRows,
      activeErrorPatterns: activePatterns,
      zpdChapterCode: zpd?.code ?? null,
      zpdConceptName: zpd?.name ?? null,
      repairContent,
      catalogSize,
      reviewQueue,
      recentAttempts,
    };
  }

  private resolveAbBucket(userId: string): AbBucket {
    let hash = 0;
    for (let i = 0; i < userId.length; i++) {
      hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
    }
    return hash % 2 === 0 ? 'orchestrator' : 'control';
  }

  private async loadWeakConcepts(userId: string): Promise<WeakConceptRow[]> {
    const rows = await this.prisma.masteryTrajectory.findMany({
      where: { userId },
      orderBy: [{ masteryScore: 'asc' }, { evidenceCount: 'desc' }],
      take: 5,
      include: { concept: { select: { id: true, code: true, name: true } } },
    });
    return rows.map((r) => ({
      conceptId: r.conceptId,
      code: r.concept.code,
      name: r.concept.name,
      masteryScore: r.masteryScore,
      pLearned: null,
    }));
  }

  private async loadActiveErrorPatterns(userId: string): Promise<ActiveErrorPatternRow[]> {
    const rows = await this.prisma.errorPatternProfile.findMany({
      where: { userId, status: ErrorPatternStatus.ACTIVE },
      orderBy: [{ severity: 'desc' }, { recentFrequency: 'desc' }],
      take: 3,
    });
    return rows.map((r) => ({
      id: r.id,
      errorCode: r.errorCode,
      conceptId: r.conceptId,
      status: r.status,
      frequency: r.frequency,
      recentFrequency: r.recentFrequency,
      severity: r.severity,
    }));
  }

  private async loadReviewQueue(userId: string): Promise<ReviewQueueRow[]> {
    const now = new Date();
    const rows = await this.prisma.wrongNote.findMany({
      where: {
        userId,
        status: { not: 'MASTERED' },
        OR: [{ nextReviewAt: null }, { nextReviewAt: { lte: now } }],
      },
      orderBy: [{ nextReviewAt: { sort: 'asc', nulls: 'first' } }],
      take: 5,
      select: { id: true, problemId: true, nextReviewAt: true },
    });
    return rows.map((n) => ({
      id: n.id,
      problemId: n.problemId,
      nextReviewAt: n.nextReviewAt?.toISOString() ?? null,
    }));
  }

  private async loadRecentAttempts(
    userId: string,
    sessionId?: string,
  ): Promise<RecentAttemptRow[]> {
    const where: { userId: string; sessionId?: string } = { userId };
    if (sessionId) where.sessionId = sessionId;
    const rows = await this.prisma.attempt.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { isCorrect: true, hintUsed: true, durationSec: true },
    });
    return rows;
  }

  private async loadProblemConceptIds(problemId: string): Promise<string[]> {
    const problem = await this.prisma.problem.findUnique({
      where: { id: problemId },
      select: { concepts: { select: { conceptId: true } } },
    });
    return problem?.concepts.map((c) => c.conceptId) ?? [];
  }

  private selectTactic(ctx: {
    weakRows: WeakConceptRow[];
    activePatterns: ActiveErrorPatternRow[];
    recentAttempts: RecentAttemptRow[];
    problemConceptIds: string[];
  }): OrchestratorTactic {
    const topPattern = ctx.activePatterns[0];
    if (
      topPattern &&
      (topPattern.severity.toLowerCase() === 'high' || topPattern.recentFrequency >= 3)
    ) {
      return 'REPAIR';
    }

    if (ctx.recentAttempts.length >= 2) {
      const wrong = ctx.recentAttempts.filter((a) => !a.isCorrect).length;
      if (wrong >= 2) return 'HINT';
      const hintHeavy = ctx.recentAttempts.filter((a) => a.hintUsed).length;
      if (hintHeavy >= 2 && wrong >= 1) return 'META';
    }

    if (ctx.problemConceptIds.length > 0 && ctx.weakRows.length > 0) {
      const scoped = ctx.weakRows.filter((w) => ctx.problemConceptIds.includes(w.conceptId));
      if (scoped.length > 0 && scoped.every((w) => w.masteryScore >= 75)) {
        return 'CHALLENGE';
      }
    }

    const zpd = ctx.weakRows[0];
    if (zpd && zpd.masteryScore < 40) {
      return 'PROBE';
    }

    return 'HINT';
  }

  private maxHintForTactic(tactic: OrchestratorTactic): number {
    switch (tactic) {
      case 'PROBE':
        return 1;
      case 'HINT':
        return 2;
      case 'REPAIR':
        return 2;
      case 'CHALLENGE':
        return 1;
      case 'META':
        return 0;
      default:
        return 2;
    }
  }

  private perspectiveForTactic(tactic: OrchestratorTactic, userId: string): string {
    if (tactic === 'REPAIR') return '단계별';
    if (tactic === 'CHALLENGE') return '공식 중심';
    const idx = userId.charCodeAt(0) % PERSPECTIVES.length;
    return PERSPECTIVES[idx];
  }

  private buildReason(
    tactic: OrchestratorTactic,
    zpd: WeakConceptRow | null,
    patterns: ActiveErrorPatternRow[],
    attempts: RecentAttemptRow[],
  ): string {
    if (tactic === 'REPAIR' && patterns[0]) {
      return `Active error pattern ${this.safeCode(patterns[0].errorCode)} (${this.safeCode(patterns[0].severity)}) on weak concept.`;
    }
    if (tactic === 'HINT' && attempts.filter((a) => !a.isCorrect).length >= 2) {
      return 'Recent attempts show repeated struggle; scaffold with hints.';
    }
    if (tactic === 'CHALLENGE') {
      return 'Mastery on current problem concepts is strong; increase challenge.';
    }
    if (tactic === 'PROBE' && zpd) {
      return `Low evidence on ZPD concept ${this.safeCode(zpd.code)} (mastery ${Math.round(zpd.masteryScore)}).`;
    }
    if (tactic === 'META') {
      return 'Hint reliance detected; encourage planning and self-check.';
    }
    return 'Default tutoring policy: guided hint path.';
  }

  private safeCode(value: string): string {
    const cleaned = value.replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, 64);
    return cleaned || 'unknown';
  }

  private buildRepairContent(
    pattern: ActiveErrorPatternRow,
    zpd: WeakConceptRow | null,
  ): Record<string, unknown> {
    return {
      errorCode: pattern.errorCode,
      conceptId: pattern.conceptId,
      focusConceptCode: zpd?.code ?? null,
      focusConceptName: zpd?.name ?? null,
      message: `Let's repair the "${pattern.errorCode}" mistake step by step before moving on.`,
      steps: [
        'Identify where the error appeared in your solution.',
        'Recall the correct rule or formula for this step.',
        'Try a similar sub-problem without looking at the final answer.',
      ],
    };
  }
}
