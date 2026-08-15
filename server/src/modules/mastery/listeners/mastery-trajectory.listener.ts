import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ErrorCode, MasteryUpdateSource, SessionContext } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { LearningEventsService } from '../../learning-events/learning-events.service';
import { MasteryTrajectoryService } from '../mastery-trajectory.service';
import { ErrorPatternService } from '../error-pattern.service';
import { versionedPayload } from '../../memory/memory-payload.util';

/**
 * attempt.completed → MasteryTrajectory + ErrorPatternProfile (derived cache only).
 * L2 ConceptEvidence is owned by AttemptCaptureService / HomeworkCaptureService.
 */
interface AttemptCompletedPayload {
  id: string;
  userId: string;
  problemId: string;
  isCorrect: boolean;
  durationSec: number;
  hintUsed?: boolean;
  confidence?: number | null;
  errorCodes?: ErrorCode[];
  isRetry?: boolean;
  tenantId?: string | null;
  performanceRatio?: number | null;
  context?: SessionContext;
}

@Injectable()
export class MasteryTrajectoryListener {
  private readonly logger = new Logger(MasteryTrajectoryListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly trajectory: MasteryTrajectoryService,
    private readonly errorPattern: ErrorPatternService,
    private readonly learningEvents: LearningEventsService,
  ) {}

  @OnEvent('attempt.completed')
  async onAttemptCompleted(payload: AttemptCompletedPayload): Promise<void> {
    if (payload.isRetry) return;

    // Homework cognitive spine uses ontology StudentConceptMastery only.
    if (payload.context === SessionContext.HOMEWORK) {
      return;
    }

    const problem = await this.prisma.problem.findUnique({
      where: { id: payload.problemId },
      select: {
        difficultyLevel: true,
        expectedTimeSec: true,
        concepts: { select: { conceptId: true, weight: true } },
      },
    });
    if (!problem || problem.concepts.length === 0) return;

    const conceptIds = problem.concepts.map((c) => c.conceptId);
    const performanceRatio =
      typeof payload.performanceRatio === 'number'
        ? payload.performanceRatio
        : payload.isCorrect
          ? 1
          : 0;

    const trajectories = await this.prisma.masteryTrajectory.findMany({
      where: { userId: payload.userId, conceptId: { in: conceptIds } },
      select: { conceptId: true, masteryScore: true },
    });
    const masteryByConcept = new Map(trajectories.map((t) => [t.conceptId, t.masteryScore]));

    for (const cid of conceptIds) {
      const hasActive = await this.errorPattern.hasActiveForConcept(payload.userId, cid);
      try {
        const updated = await this.trajectory.updateAfterAttempt({
          userId: payload.userId,
          conceptId: cid,
          tenantId: payload.tenantId ?? null,
          attemptId: payload.id,
          isCorrect: payload.isCorrect,
          durationSec: payload.durationSec,
          expectedTimeSec: problem.expectedTimeSec ?? null,
          hintUsed: payload.hintUsed === true,
          difficultyLevel: problem.difficultyLevel,
          confidence: payload.confidence ?? null,
          hasActiveErrorPattern: hasActive,
          source: MasteryUpdateSource.RULE_BASED,
          performanceRatio,
          context: payload.context ?? SessionContext.STUDY,
        });

        await this.learningEvents.emit({
          userId: payload.userId,
          eventType: 'mastery.updated',
          entityType: 'attempt',
          entityId: payload.id,
          conceptId: cid,
          tenantId: payload.tenantId ?? null,
          payload: versionedPayload('learningEventPayload', {
            masteryScore: updated.score,
            delta: updated.delta,
            isCorrect: payload.isCorrect,
            performanceRatio,
            isDerivedCache: true,
          }),
        });
      } catch (err) {
        this.logger.error(`Mastery update failed for concept ${cid}: ${(err as Error).message}`);
      }
    }

    if (payload.errorCodes && payload.errorCodes.length > 0) {
      try {
        await this.errorPattern.updateAfterAttempt({
          userId: payload.userId,
          tenantId: payload.tenantId ?? null,
          attemptId: payload.id,
          conceptIds,
          errorCodes: payload.errorCodes,
          isCorrect: payload.isCorrect,
          masteryScoreByConcept: masteryByConcept,
        });

        for (const cid of conceptIds) {
          await this.learningEvents.emit({
            userId: payload.userId,
            eventType: 'error_pattern.updated',
            entityType: 'attempt',
            entityId: payload.id,
            conceptId: cid,
            tenantId: payload.tenantId ?? null,
            payload: versionedPayload('learningEventPayload', { errorCodes: payload.errorCodes }),
          });
        }
      } catch (err) {
        this.logger.error(`ErrorPattern update failed: ${(err as Error).message}`);
      }
    } else if (payload.isCorrect) {
      try {
        await this.errorPattern.updateAfterAttempt({
          userId: payload.userId,
          tenantId: payload.tenantId ?? null,
          attemptId: payload.id,
          conceptIds,
          errorCodes: [],
          isCorrect: true,
          masteryScoreByConcept: masteryByConcept,
        });
      } catch (err) {
        this.logger.warn(`ErrorPattern refresh on correct failed: ${(err as Error).message}`);
      }
    }
  }
}
