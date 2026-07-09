import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import {
  ASSIGNMENT_GRADING_QUEUE,
  GRADE_SUBMISSION_JOB,
  type GradeSubmissionPayload,
} from './corrector.service';
import { AssignmentGradingService } from './assignment-grading.service';

@Injectable()
export class AssignmentGradingQueueService {
  private readonly logger = new Logger(AssignmentGradingQueueService.name);
  private readonly inlineGrading = process.env.REDIS_MOCK === 'true';

  constructor(
    @Optional() @InjectQueue(ASSIGNMENT_GRADING_QUEUE) private readonly queue: Queue | null,
    private readonly grading: AssignmentGradingService,
  ) {}

  async enqueueSubmissionGrading(payload: GradeSubmissionPayload): Promise<void> {
    if (this.inlineGrading || !this.queue) {
      setImmediate(() => {
        void this.grading.gradeSubmission(payload).catch((error: Error) => {
          this.logger.error(`Inline grading failed for ${payload.submissionId}: ${error.message}`);
        });
      });
      this.logger.log(`Scheduled inline grading for submission ${payload.submissionId}`);
      return;
    }

    // Guard with a timeout so a broken Redis connection can never hang the
    // student's submit request.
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
