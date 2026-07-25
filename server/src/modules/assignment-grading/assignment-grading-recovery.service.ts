import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AssignmentGradingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AssignmentGradingQueueService } from './assignment-grading-queue.service';
import { AssignmentGradingService } from './assignment-grading.service';
import { readGradingRecoveryAttempts } from './grading-recovery.util';

const STALE_PROCESSING_MS = 15 * 60 * 1000;
const MAX_RECOVERY_ATTEMPTS = 2;
const DEFAULT_CONCURRENCY = 2;
const RECOVERY_TAKE = 50;
const RECOVERY_CONCURRENCY_MAX = 3;

function recoveryConcurrency(): number {
  const raw = Number(process.env.GRADING_RECOVERY_CONCURRENCY ?? DEFAULT_CONCURRENCY);
  if (!Number.isFinite(raw)) return DEFAULT_CONCURRENCY;
  return Math.min(RECOVERY_CONCURRENCY_MAX, Math.max(1, raw));
}

type RecoveryCandidate = {
  id: string;
  assignmentId: string;
  studentId: string;
  gradingStatus: AssignmentGradingStatus;
  gradingSummary: Prisma.JsonValue | null;
};

@Injectable()
export class AssignmentGradingRecoveryService implements OnModuleInit {
  private readonly logger = new Logger(AssignmentGradingRecoveryService.name);
  private readonly inlineGrading =
    process.env.INLINE_ASSIGNMENT_GRADING === 'true' || process.env.REDIS_MOCK === 'true';

  constructor(
    private readonly prisma: PrismaService,
    private readonly gradingQueue: AssignmentGradingQueueService,
    private readonly grading: AssignmentGradingService,
  ) {}

  async onModuleInit(): Promise<void> {
    if ((process.env.SKIP_GRADING_RECOVERY || '').toLowerCase() === 'true') {
      this.logger.log('SKIP_GRADING_RECOVERY=true — boot recovery disabled');
      return;
    }

    const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS);
    const candidates = await this.prisma.assignmentSubmission.findMany({
      where: {
        OR: [
          { gradingStatus: AssignmentGradingStatus.QUEUED },
          {
            gradingStatus: AssignmentGradingStatus.PROCESSING,
            updatedAt: { lt: staleBefore },
          },
          { gradingStatus: AssignmentGradingStatus.FAILED },
        ],
        assignment: { gradingEnabled: true, gradingSetup: { not: Prisma.DbNull } },
        answerCopies: { some: {} },
      },
      select: {
        id: true,
        assignmentId: true,
        studentId: true,
        gradingStatus: true,
        gradingSummary: true,
      },
      take: RECOVERY_TAKE,
      orderBy: { updatedAt: 'asc' },
    });

    const eligible = candidates.filter((row) => {
      if (row.gradingStatus !== AssignmentGradingStatus.FAILED) return true;
      return readGradingRecoveryAttempts(row.gradingSummary) < MAX_RECOVERY_ATTEMPTS;
    });

    if (!eligible.length) return;

    const concurrency = recoveryConcurrency();
    this.logger.log(
      `Scheduling recovery for ${eligible.length} submission(s) (concurrency=${concurrency}, non-blocking boot)`,
    );

    // Never block Nest listen / auth on AI recovery (especially INLINE_ASSIGNMENT_GRADING).
    setImmediate(() => {
      void this.runPool(eligible, concurrency, (submission) => this.recoverOne(submission)).catch(
        (error) => {
          this.logger.warn(`Grading recovery pool failed: ${(error as Error).message}`);
        },
      );
    });
  }

  private async recoverOne(submission: RecoveryCandidate): Promise<void> {
    try {
      const priorAttempts = readGradingRecoveryAttempts(submission.gradingSummary);
      const nextAttempts =
        submission.gradingStatus === AssignmentGradingStatus.FAILED
          ? priorAttempts + 1
          : priorAttempts;

      await this.prisma.assignmentSubmission.update({
        where: { id: submission.id },
        data: {
          gradingStatus: AssignmentGradingStatus.QUEUED,
          gradingProgress: Prisma.JsonNull,
          // Keep recoveryAttempts across retries; clear error text until the next failure.
          gradingSummary:
            nextAttempts > 0
              ? ({ recoveryAttempts: nextAttempts } as unknown as Prisma.InputJsonValue)
              : Prisma.JsonNull,
        },
      });

      const payload = {
        submissionId: submission.id,
        assignmentId: submission.assignmentId,
        studentId: submission.studentId,
      };

      // Always go through the queue service so INLINE/REDIS_MOCK uses the
      // shared concurrency semaphore (direct gradeSubmission bypassed the cap).
      this.gradingQueue.enqueueSubmissionGrading(payload);
    } catch (error) {
      this.logger.warn(
        `Could not recover grading for ${submission.id}: ${(error as Error).message}`,
      );
    }
  }

  private async runPool<T>(
    items: T[],
    concurrency: number,
    worker: (item: T) => Promise<void>,
  ): Promise<void> {
    let index = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (index < items.length) {
        const current = items[index];
        index += 1;
        await worker(current);
      }
    });
    await Promise.all(runners);
  }
}
