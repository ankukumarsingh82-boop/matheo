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
    await this.queue.add(GRADE_SUBMISSION_JOB, payload, {
      jobId: `grade-${payload.submissionId}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 3000 },
      removeOnComplete: 100,
      removeOnFail: 200,
    });
    this.logger.log(`Queued grading for submission ${payload.submissionId}`);
  }
}
