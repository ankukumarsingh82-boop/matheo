import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { AssignmentGradingStatus } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import {
  ASSIGNMENT_GRADING_QUEUE,
  GRADE_SUBMISSION_JOB,
  SOLVE_ASSIGNMENT_JOB,
  type GradeSubmissionPayload,
  type SolveAssignmentPayload,
} from './corrector.service';
import { AssignmentGradingService } from './assignment-grading.service';

@Injectable()
export class AssignmentGradingQueueService {
  private readonly logger = new Logger(AssignmentGradingQueueService.name);
  private readonly inlineGrading =
    process.env.INLINE_ASSIGNMENT_GRADING === 'true' || process.env.REDIS_MOCK === 'true';
  /** Cap parallel inline grading (REDIS_MOCK / INLINE) so AOAI is not slammed. */
  private readonly inlineConcurrency = Math.min(
    5,
    Math.max(1, Number(process.env.ASSIGNMENT_GRADING_CONCURRENCY ?? 2) || 2),
  );
  private inlineActive = 0;
  private readonly inlineWaiters: Array<() => void> = [];

  constructor(
    @Optional() @InjectQueue(ASSIGNMENT_GRADING_QUEUE) private readonly queue: Queue | null,
    private readonly grading: AssignmentGradingService,
    private readonly prisma: PrismaService,
  ) {}

  private async acquireInlineSlot(): Promise<void> {
    if (this.inlineActive < this.inlineConcurrency) {
      this.inlineActive += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.inlineWaiters.push(() => {
        this.inlineActive += 1;
        resolve();
      });
    });
  }

  private releaseInlineSlot(): void {
    this.inlineActive = Math.max(0, this.inlineActive - 1);
    const next = this.inlineWaiters.shift();
    if (next) next();
  }

  /**
   * Schedule grading without blocking the student's submit HTTP response.
   * Production uses INLINE_ASSIGNMENT_GRADING (AmitSirWork-style direct corrector
   * call). BullMQ remains available for local/dev when Redis is healthy.
   */
  enqueueSubmissionGrading(payload: GradeSubmissionPayload): void {
    if (this.inlineGrading || !this.queue) {
      setImmediate(() => {
        void (async () => {
          await this.acquireInlineSlot();
          try {
            await this.grading.gradeSubmission(payload);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`Inline grading failed for ${payload.submissionId}: ${message}`);
          } finally {
            this.releaseInlineSlot();
          }
        })();
      });
      this.logger.log(
        `Scheduled inline grading for submission ${payload.submissionId} (cap=${this.inlineConcurrency})`,
      );
      return;
    }

    setImmediate(() => {
      void this.enqueueToBull(payload).catch((error: Error) => {
        this.logger.error(
          `Could not enqueue grading for submission ${payload.submissionId}: ${error.message}`,
        );
        void this.prisma.assignmentSubmission
          .update({
            where: { id: payload.submissionId },
            data: { gradingStatus: AssignmentGradingStatus.FAILED },
          })
          .catch(() => undefined);
      });
    });
    this.logger.log(`Scheduling BullMQ grading for submission ${payload.submissionId}`);
  }

  private async enqueueToBull(payload: GradeSubmissionPayload): Promise<void> {
    if (!this.queue) return;

    await Promise.race([
      this.queue.add(GRADE_SUBMISSION_JOB, payload, {
        jobId: `grade-${payload.submissionId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Grading queue enqueue timed out')), 10_000),
      ),
    ]);
    this.logger.log(`Queued grading for submission ${payload.submissionId}`);
  }

  /**
   * Schedule model-solution generation once per assignment after publish.
   * Uses the same inline / BullMQ pattern as grading so publish stays fast.
   */
  enqueueAssignmentSolve(payload: SolveAssignmentPayload): void {
    void this.grading.markSolutionsPending(payload.assignmentId).catch((error: Error) => {
      this.logger.warn(
        `Could not mark solutions pending for ${payload.assignmentId}: ${error.message}`,
      );
    });

    if (this.inlineGrading || !this.queue) {
      setImmediate(() => {
        void (async () => {
          await this.acquireInlineSlot();
          try {
            await this.grading.solveAssignmentQuestions(payload.assignmentId);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(
              `Inline solve failed for assignment ${payload.assignmentId}: ${message}`,
            );
          } finally {
            this.releaseInlineSlot();
          }
        })();
      });
      this.logger.log(`Scheduled inline solve for assignment ${payload.assignmentId}`);
      return;
    }

    setImmediate(() => {
      void this.enqueueSolveToBull(payload).catch((error: Error) => {
        this.logger.error(
          `Could not enqueue solve for assignment ${payload.assignmentId}: ${error.message}`,
        );
      });
    });
    this.logger.log(`Scheduling BullMQ solve for assignment ${payload.assignmentId}`);
  }

  private async enqueueSolveToBull(payload: SolveAssignmentPayload): Promise<void> {
    if (!this.queue) return;

    await Promise.race([
      this.queue.add(SOLVE_ASSIGNMENT_JOB, payload, {
        jobId: `solve-${payload.assignmentId}`,
        attempts: 2,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 50,
        removeOnFail: 100,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Solve queue enqueue timed out')), 10_000),
      ),
    ]);
    this.logger.log(`Queued solve for assignment ${payload.assignmentId}`);
  }
}
