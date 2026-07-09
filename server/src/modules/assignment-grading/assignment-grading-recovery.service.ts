import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AssignmentGradingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AssignmentGradingQueueService } from './assignment-grading-queue.service';

@Injectable()
export class AssignmentGradingRecoveryService implements OnModuleInit {
  private readonly logger = new Logger(AssignmentGradingRecoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gradingQueue: AssignmentGradingQueueService,
  ) {}

  async onModuleInit(): Promise<void> {
    const stuck = await this.prisma.assignmentSubmission.findMany({
      where: {
        gradingStatus: {
          in: [AssignmentGradingStatus.QUEUED, AssignmentGradingStatus.FAILED],
        },
        assignment: { gradingEnabled: true, gradingSetup: { not: Prisma.DbNull } },
        answerCopies: { some: {} },
      },
      select: {
        id: true,
        assignmentId: true,
        studentId: true,
      },
      take: 50,
    });

    if (!stuck.length) return;

    this.logger.log(`Recovering ${stuck.length} queued/failed submission(s) for grading`);
    for (const submission of stuck) {
      try {
        await this.prisma.assignmentSubmission.update({
          where: { id: submission.id },
          data: {
            gradingStatus: AssignmentGradingStatus.QUEUED,
            gradingSummary: Prisma.JsonNull,
          },
        });
        await this.gradingQueue.enqueueSubmissionGrading({
          submissionId: submission.id,
          assignmentId: submission.assignmentId,
          studentId: submission.studentId,
        });
      } catch (error) {
        this.logger.warn(
          `Could not recover grading for ${submission.id}: ${(error as Error).message}`,
        );
      }
    }
  }
}
