import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AssignmentGradingStatus,
  AssignmentSubmissionStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { CorrectorService } from './corrector.service';
import { AssignmentMarkingPlanService } from './assignment-marking-plan.service';
import { buildGradingSummary, type PerQuestionMarking, type StudentGradingReport, buildRichStudentReportFromGrades } from './grading-summary.builder';
import type { CorrectorGradingSetup } from './grading-setup.mapper';
import { questionNumberForWorksheetQuestion, sanitizeGradingSetup, setupForCorrectorGrading } from './grading-setup.mapper';
import type { GradeSubmissionPayload } from './corrector.service';
import { parseCorrectorErrorBody, sanitizeGradingErrorForStudent } from './grading-error.util';
import { HomeworkCaptureService } from '../memory/homework-capture.service';
import { wrapHomeworkMarking } from '../memory/memory-capture.util';
import {
  completedGradingProgress,
  gradingProgressFromCorrectorEvent,
  initialGradingProgress,
  type GradingProgressState,
} from './grading-progress.util';
import { readGradingRecoveryAttempts } from './grading-recovery.util';

@Injectable()
export class AssignmentGradingService {
  private readonly logger = new Logger(AssignmentGradingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly corrector: CorrectorService,
    private readonly storage: StorageService,
    private readonly homeworkCapture: HomeworkCaptureService,
    private readonly markingPlanService: AssignmentMarkingPlanService,
  ) {}

  async gradeSubmission(payload: GradeSubmissionPayload): Promise<void> {
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: { id: payload.submissionId },
      include: {
        student: { select: { id: true, name: true } },
        answerCopies: true,
        assignment: {
          include: {
            classRoom: { select: { gradeLevel: true } },
            worksheetDraft: {
              include: { questions: { orderBy: { position: 'asc' } } },
            },
          },
        },
      },
    });
    if (!submission) throw new NotFoundException('Submission not found');

    const rawSetup = submission.assignment.gradingSetup as CorrectorGradingSetup | null;
    if (!rawSetup || !submission.assignment.gradingEnabled) {
      this.logger.warn(`Grading skipped for submission ${submission.id} — no setup`);
      return;
    }
    const readySetup = await this.markingPlanService.ensureReadyForGrading(
      submission.assignment.id,
      rawSetup,
    );
    const { setup, questionNumberMap } = sanitizeGradingSetup(
      setupForCorrectorGrading(readySetup),
    );
    const totalQuestions = setup.questions?.length ?? 0;
    const progressSeed = initialGradingProgress();

    await this.prisma.assignmentSubmission.update({
      where: { id: submission.id },
      data: {
        gradingStatus: AssignmentGradingStatus.PROCESSING,
        gradingProgress: progressSeed as unknown as Prisma.InputJsonValue,
      },
    });

    let latestProgress: GradingProgressState = progressSeed;
    let lastProgressWrite = 0;

    const persistProgress = async (next: GradingProgressState) => {
      latestProgress = { ...next, startedAt: progressSeed.startedAt };
      const now = Date.now();
      if (now - lastProgressWrite < 1200) return;
      lastProgressWrite = now;
      await this.prisma.assignmentSubmission.update({
        where: { id: submission.id },
        data: { gradingProgress: latestProgress as unknown as Prisma.InputJsonValue },
      });
    };

    try {
      const files = await this.loadSubmissionFiles(submission.answerCopies);
      if (!files.length) {
        throw new Error('No answer sheet files on submission');
      }

      const result = await this.runCorrectorWithRetry(
        {
          setup,
          candidateId: submission.studentId,
          candidateName: submission.student.name ?? 'Student',
          files,
        },
        {
          onEvent: async (event) => {
            if (event.type !== 'stage' && event.type !== 'item_result' && event.type !== 'heartbeat') {
              return;
            }
            const next = gradingProgressFromCorrectorEvent(latestProgress, event, totalQuestions);
            await persistProgress(next);
          },
        },
      );

      const questionByNumber = new Map(
        (submission.assignment.worksheetDraft?.questions ?? []).map((q) => [
          questionNumberForWorksheetQuestion(q),
          q,
        ]),
      );
      const hasAnswerKey = (submission.assignment.worksheetDraft?.questions ?? []).some((q) => q.answer);

      const perQuestion: PerQuestionMarking[] = result.items.map((item) => {
        const worksheetNumber = questionNumberMap.get(item.questionNumber) ?? item.questionNumber;
        return {
          questionNumber: worksheetNumber,
          awardedMarks: item.marking.awardedMarks,
          maxMarks: item.marking.totalMarks,
          prompt: item.question,
          studentWork: item.extracted.studentWork,
          extractedAnswer: item.extracted.studentAnswer,
          markingRationale: item.marking.markingRationale,
          overallFeedback: item.marking.overallFeedback,
          strengths: item.marking.strengths,
          conceptualWeaknesses: item.marking.conceptualWeaknesses,
          improvementFocus: item.marking.improvementFocus,
          markingMode: item.marking.markingMode,
          stepResults: item.marking.stepResults,
          satisfiedSteps: item.marking.satisfiedSteps,
          missingSteps: item.marking.missingSteps,
          confidence: item.extracted.extractionConfidence ?? null,
          needsReview: (item.extracted.extractionConfidence ?? 1) < 0.65
            || (item.marking.stepResults?.some((step) => !step.evidenceQuote || step.evidenceQuote === '(none)') ?? false),
        };
      });

      const { summary, studentReport } = buildGradingSummary({
        studentName: submission.student.name ?? 'Student',
        assignmentTitle: submission.assignment.title,
        submittedAt: submission.submittedAt,
        autoRelease: submission.assignment.autoReleaseGrades,
        items: perQuestion,
        hasAnswerKey,
      });

      await this.prisma.$transaction(async (tx) => {
        await tx.assignmentQuestionGrade.deleteMany({ where: { submissionId: submission.id } });
        for (const item of result.items) {
          const worksheetNumber = questionNumberMap.get(item.questionNumber) ?? item.questionNumber;
          const worksheetQuestion = questionByNumber.get(worksheetNumber);
          await tx.assignmentQuestionGrade.create({
            data: {
              submissionId: submission.id,
              worksheetQuestionId: worksheetQuestion?.id,
              questionNumber: worksheetNumber,
              prompt: item.question,
              maxMarks: item.marking.totalMarks,
              awardedMarks: item.marking.awardedMarks,
              extractedAnswer: item.extracted.studentAnswer,
              studentWork: item.extracted.studentWork,
              marking: wrapHomeworkMarking(item.marking as Record<string, unknown>) as unknown as Prisma.InputJsonValue,
              markingSchemaVersion: wrapHomeworkMarking({}).schemaVersion,
              confidence: item.extracted.extractionConfidence ?? null,
              needsReview: (item.extracted.extractionConfidence ?? 1) < 0.65
                || (item.marking.stepResults?.some((step) => !step.evidenceQuote || step.evidenceQuote === '(none)') ?? false),
            },
          });
        }

        const autoRelease = submission.assignment.autoReleaseGrades;
        await tx.assignmentSubmission.update({
          where: { id: submission.id },
          data: {
            gradingStatus: AssignmentGradingStatus.COMPLETED,
            gradingProgress: completedGradingProgress() as unknown as Prisma.InputJsonValue,
            marksScored: result.totalAwarded,
            maxMarks: result.totalPossible,
            gradingSummary: summary as unknown as Prisma.InputJsonValue,
            studentReport: studentReport as unknown as Prisma.InputJsonValue,
            gradedAt: new Date(),
            status: autoRelease ? AssignmentSubmissionStatus.GRADED : AssignmentSubmissionStatus.SUBMITTED,
            releasedToStudentAt: autoRelease ? new Date() : null,
            reviewedById: null,
            reviewedAt: null,
          },
        });
      });

      const classLevel = submission.assignment.classRoom?.gradeLevel
        ? (() => {
            const match = String(submission.assignment.classRoom?.gradeLevel).match(/CLASS_(\d+)/);
            return match ? Number(match[1]) : null;
          })()
        : null;

      await this.homeworkCapture.afterHomeworkGraded({
        submissionId: submission.id,
        studentId: submission.studentId,
        assignmentTitle: submission.assignment.title,
        classLevel,
        chapterLabel:
          (submission.assignment.worksheetDraft as { chapterLabel?: string } | null)?.chapterLabel ?? null,
        gradeLevel: submission.assignment.classRoom?.gradeLevel ?? null,
        items: result.items.map((item) => ({
          questionNumber: questionNumberMap.get(item.questionNumber) ?? item.questionNumber,
          question: item.question,
          marking: item.marking,
          extracted: item.extracted,
        })),
        questionByNumber,
        answerCopies: submission.answerCopies.map((c) => ({ id: c.id, metadata: c.metadata })),
      });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : String(error);
      const message = sanitizeGradingErrorForStudent(parseCorrectorErrorBody(rawMessage)) ?? rawMessage;
      this.logger.error(`Grading failed for ${submission.id}: ${rawMessage}`);
      // Preserve recoveryAttempts so boot recovery can cap infinite AOAI retries.
      const recoveryAttempts = readGradingRecoveryAttempts(submission.gradingSummary);
      const failedSummary: Record<string, unknown> = { gradingError: message };
      if (recoveryAttempts > 0) failedSummary.recoveryAttempts = recoveryAttempts;
      await this.prisma.assignmentSubmission.update({
        where: { id: submission.id },
        data: {
          gradingStatus: AssignmentGradingStatus.FAILED,
          gradingProgress: Prisma.JsonNull,
          gradingSummary: failedSummary as unknown as Prisma.InputJsonValue,
        },
      });
      throw error;
    }
  }

  private isTransientGradingError(error: unknown): boolean {
    const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
    return (
      message.includes('operation was aborted')
      || message.includes('aborted')
      || message.includes('timed out')
      || message.includes('timeout')
      || message.includes('fetch failed')
      || message.includes('econnreset')
      || message.includes('503')
      || message.includes('504')
    );
  }

  private async runCorrectorWithRetry(
    input: Parameters<CorrectorService['markCandidate']>[0],
    options: Parameters<CorrectorService['markCandidate']>[1],
  ) {
    try {
      return await this.corrector.markCandidate(input, options);
    } catch (error) {
      if (!this.isTransientGradingError(error)) throw error;
      this.logger.warn(
        `Transient corrector failure for ${input.candidateId}, retrying once: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      await new Promise((resolve) => setTimeout(resolve, 3000));
      return this.corrector.markCandidate(input, options);
    }
  }

  private async loadSubmissionFiles(
    copies: Array<{ blobKey: string | null; fileUrl: string | null; fileName: string | null; mimeType: string | null }>,
    attempt = 0,
  ): Promise<Array<{ filename: string; buffer: Buffer; mimeType: string }>> {
    const files: Array<{ filename: string; buffer: Buffer; mimeType: string }> = [];
    const errors: string[] = [];

    for (const copy of copies) {
      const reference = copy.blobKey ?? copy.fileUrl;
      if (!reference) continue;

      try {
        const resolvedKey = this.storage.resolveKey(reference);
        const stored = await this.storage.read(reference);
        this.logger.log(
          `Loaded submission file ${copy.fileName ?? reference} (key=${resolvedKey}, bytes=${stored.buffer.length})`,
        );
        files.push({
          filename: copy.fileName ?? 'answer-sheet',
          buffer: stored.buffer,
          mimeType: copy.mimeType ?? stored.contentType ?? 'application/octet-stream',
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(`${copy.fileName ?? reference}: ${message}`);
      }
    }

    if (!files.length && errors.length) {
      if (attempt === 0) {
        this.logger.warn(`Submission file load failed, retrying once in 2s: ${errors.join('; ')}`);
        await new Promise((resolve) => setTimeout(resolve, 2000));
        return this.loadSubmissionFiles(copies, attempt + 1);
      }
      throw new Error(`Could not load submission files: ${errors.join('; ')}`);
    }

    return files;
  }
}
