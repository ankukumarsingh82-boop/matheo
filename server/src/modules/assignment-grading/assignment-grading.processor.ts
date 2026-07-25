import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { AssignmentGradingService } from './assignment-grading.service';
import {
  ASSIGNMENT_GRADING_QUEUE,
  GRADE_SUBMISSION_JOB,
  SOLVE_ASSIGNMENT_JOB,
  type GradeSubmissionPayload,
  type SolveAssignmentPayload,
} from './corrector.service';

function gradingWorkerConcurrency(): number {
  const raw = Number(process.env.ASSIGNMENT_GRADING_CONCURRENCY ?? 2);
  if (!Number.isFinite(raw)) return 2;
  return Math.min(5, Math.max(1, raw));
}

@Processor(ASSIGNMENT_GRADING_QUEUE, { concurrency: gradingWorkerConcurrency() })
export class AssignmentGradingProcessor extends WorkerHost {
  private readonly logger = new Logger(AssignmentGradingProcessor.name);

  constructor(private readonly grading: AssignmentGradingService) {
    super();
  }

  async process(job: Job<GradeSubmissionPayload | SolveAssignmentPayload>): Promise<void> {
    if (job.name === GRADE_SUBMISSION_JOB) {
      const payload = job.data as GradeSubmissionPayload;
      await this.grading.gradeSubmission(payload);
      this.logger.log(`Graded submission ${payload.submissionId}`);
      return;
    }
    if (job.name === SOLVE_ASSIGNMENT_JOB) {
      const payload = job.data as SolveAssignmentPayload;
      await this.grading.solveAssignmentQuestions(payload.assignmentId);
      this.logger.log(`Solved assignment ${payload.assignmentId}`);
      return;
    }
    throw new Error(`Unknown job: ${job.name}`);
  }
}
