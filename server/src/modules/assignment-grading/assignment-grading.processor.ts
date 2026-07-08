import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { AssignmentGradingService } from './assignment-grading.service';
import {
  ASSIGNMENT_GRADING_QUEUE,
  GRADE_SUBMISSION_JOB,
  type GradeSubmissionPayload,
} from './corrector.service';

@Processor(ASSIGNMENT_GRADING_QUEUE, { concurrency: Number(process.env.ASSIGNMENT_GRADING_CONCURRENCY ?? 2) })
export class AssignmentGradingProcessor extends WorkerHost {
  private readonly logger = new Logger(AssignmentGradingProcessor.name);

  constructor(private readonly grading: AssignmentGradingService) {
    super();
  }

  async process(job: Job<GradeSubmissionPayload>): Promise<void> {
    if (job.name !== GRADE_SUBMISSION_JOB) {
      throw new Error(`Unknown job: ${job.name}`);
    }
    await this.grading.gradeSubmission(job.data);
    this.logger.log(`Graded submission ${job.data.submissionId}`);
  }
}
