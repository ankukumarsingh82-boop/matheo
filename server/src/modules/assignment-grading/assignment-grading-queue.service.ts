import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import {
  ASSIGNMENT_GRADING_QUEUE,
  GRADE_SUBMISSION_JOB,
  type GradeSubmissionPayload,
} from './corrector.service';

@Injectable()
export class AssignmentGradingQueueService {
  private readonly logger = new Logger(AssignmentGradingQueueService.name);

  constructor(@InjectQueue(ASSIGNMENT_GRADING_QUEUE) private readonly queue: Queue) {}

  async enqueueSubmissionGrading(payload: GradeSubmissionPayload): Promise<void> {
    // Guard with a timeout so a broken Redis connection can never hang the
    // student's submit request; the teacher can trigger a regrade later.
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
