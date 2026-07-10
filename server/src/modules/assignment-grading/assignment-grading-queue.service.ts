import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { AssignmentGradingStatus } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import {
  ASSIGNMENT_GRADING_QUEUE,
  GRADE_SUBMISSION_JOB,
  type GradeSubmissionPayload,
} from './corrector.service';
import { AssignmentGradingService } from './assignment-grading.service';

@Injectable()
export class AssignmentGradingQueueService {
  private readonly logger = new Logger(AssignmentGradingQueueService.name);
  private readonly inlineGrading =
    process.env.INLINE_ASSIGNMENT_GRADING === 'true' || process.env.REDIS_MOCK === 'true';

  constructor(
    @Optional() @InjectQueue(ASSIGNMENT_GRADING_QUEUE) private readonly queue: Queue | null,
    private readonly grading: AssignmentGradingService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Schedule grading without blocking the student's submit HTTP response.
   * Production uses INLINE_ASSIGNMENT_GRADING (AmitSirWork-style direct corrector
   * call). BullMQ remains available for local/dev when Redis is healthy.
   */
  enqueueSubmissionGrading(payload: GradeSubmissionPayload): void {
    if (this.inlineGrading || !this.queue) {
      setImmediate(() => {
        void this.grading.gradeSubmission(payload).catch((error: Error) => {
          this.logger.error(`Inline grading failed for ${payload.submissionId}: ${error.message}`);
        });
      });
      this.logger.log(`Scheduled inline grading for submission ${payload.submissionId}`);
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
}
