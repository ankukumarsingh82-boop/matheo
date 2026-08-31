import { correctorSubject } from '../../common/subject';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AssignmentGradingStatus,
  AssignmentSubmissionStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { CorrectorService } from './corrector.service';
import { buildGradingSummary, type PerQuestionMarking } from './grading-summary.builder';
import type { CorrectorGradingSetup } from './grading-setup.mapper';
import {
  appendDiagramCaptionToStem,
  buildGradingSetupFromWorksheetQuestions,
  collectDiagramImageUrls,
  collectReadyDiagramCaption,
  isExamHeaderPrompt,
  normalizeModelSolution,
  parseQuestionSolution,
  questionNumberForWorksheetQuestion,
  gradeLevelToClassNumber,
  sanitizeGradingSetup,
} from './grading-setup.mapper';
import type { GradeSubmissionPayload } from './corrector.service';
import { parseCorrectorErrorBody, sanitizeGradingErrorForStudent } from './grading-error.util';
import { parseHomeworkStructuredAnswers } from './homework-ui-answers';
import { HomeworkCaptureService } from '../memory/homework-capture.service';
import { wrapHomeworkEvidenceEnvelope } from '../memory/homework-evidence.mapper';
import { quickDiagramDescribeAction } from './quick-diagram-describe';
import {
  completedGradingProgress,
  gradingProgressFromCorrectorEvent,
  initialGradingProgress,
  type GradingProgressState,
} from './grading-progress.util';
import { readGradingRecoveryAttempts } from './grading-recovery.util';
import {
  mergeGradingArtifacts,
  stripNullBytesForJson,
  type ExtractedAnswerArtifact,
  type GradingArtifacts,
  type QuestionMappingArtifact,
} from './grading-artifacts';
import type { QuestionMappingItem } from './corrector.service';

@Injectable()
export class AssignmentGradingService {
  private readonly logger = new Logger(AssignmentGradingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly corrector: CorrectorService,
    private readonly storage: StorageService,
    private readonly homeworkCapture: HomeworkCaptureService,
  ) {}

  /**
   * Solve every unsolved worksheet question for an assignment once (per
   * assignment, not per student). Runs at publish time; grading has a backfill
   * for old assignments and failed jobs. Never overwrites a teacher-provided
   * or knowledge-base solution — only questions with a null solution are solved.
   */
  async solveAssignmentQuestions(assignmentId: string): Promise<void> {
    // Captions first so text-only solve can use publish-time figure descriptions.
    await this.describeAssignmentDiagrams(assignmentId);
    await this.patchSolutionsStatus(assignmentId, { status: 'pending' });
    try {
      let incomplete = await this.runSolvePass(assignmentId);
      if (incomplete > 0) {
        this.logger.warn(
          `Retrying solve for ${incomplete} remaining question(s) on assignment ${assignmentId}`,
        );
        incomplete = await this.runSolvePass(assignmentId);
      }
      if (incomplete > 0) {
        await this.patchSolutionsStatus(assignmentId, {
          status: 'failed',
          error: `${incomplete} question(s) still missing solutions after retry`,
        });
      } else {
        await this.patchSolutionsStatus(assignmentId, { status: 'ready' });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.patchSolutionsStatus(assignmentId, {
        status: 'failed',
        error: message,
      }).catch(() => undefined);
      throw error;
    }
  }

  /** Mark solutions as pending when the publish-time solve job is scheduled. */
  async markSolutionsPending(assignmentId: string): Promise<void> {
    await this.patchSolutionsStatus(assignmentId, { status: 'pending' });
  }

  /**
   * Describe all attached question images (auto-crops + teacher adds).
   * Stores captions on question metadata for solve/mark/admin only.
   */
  async describeAssignmentDiagrams(assignmentId: string): Promise<void> {
    const assignment = await this.prisma.classAssignment.findUnique({
      where: { id: assignmentId },
      include: {
        classRoom: { select: { subject: true } },
        worksheetDraft: {
          include: { questions: { orderBy: { position: 'asc' } } },
        },
      },
    });
    const questions = assignment?.worksheetDraft?.questions ?? [];
    if (!questions.length) return;

    for (const question of questions) {
      if (isExamHeaderPrompt(question.prompt)) continue;
      const meta = { ...((question.metadata ?? {}) as Record<string, unknown>) };
      const urls = collectLiveDiagramUrls(meta);
      if (!urls.length) {
        if (meta.diagramTextStatus) {
          meta.diagramTextStatus = null;
          meta.diagramText = null;
          await this.prisma.worksheetQuestion.update({
            where: { id: question.id },
            data: { metadata: meta as Prisma.InputJsonValue },
          });
        }
        continue;
      }

      const describeAction = quickDiagramDescribeAction({
        metadata: meta,
        questionRef: question.questionRef,
      });
      if (describeAction === 'keep-kb') {
        meta.diagramTextStatus = 'ready';
        await this.prisma.worksheetQuestion.update({
          where: { id: question.id },
          data: { metadata: meta as Prisma.InputJsonValue },
        });
        continue;
      }
      if (describeAction === 'skip-empty') {
        continue;
      }

      meta.diagramTextStatus = 'pending';
      await this.prisma.worksheetQuestion.update({
        where: { id: question.id },
        data: { metadata: meta as Prisma.InputJsonValue },
      });

      try {
        // The stem tells the vision model which features of the figure matter
        // (e.g. how many dotted regions) — without it captions miss the point.
        const passage = typeof meta.passage === 'string' ? meta.passage.trim() : '';
        const stem = question.prompt.trim();
        const questionText = [passage, stem].filter(Boolean).join('\n\n') || null;
        const images: Array<{
          mimeType: string;
          dataBase64: string;
          label?: string | null;
          questionText?: string | null;
        }> = [];
        for (const url of urls) {
          const loaded = await this.loadReferenceImages([url]);
          const image = loaded[0];
          if (!image) continue;
          images.push({
            mimeType: image.mimeType,
            dataBase64: image.dataBase64,
            label: typeof meta.originalQuestionNumber === 'string'
              ? `Q${meta.originalQuestionNumber}`
              : `Q${question.position + 1}`,
            questionText,
          });
        }
        if (!images.length) {
          meta.diagramTextStatus = 'failed';
          meta.diagramText = null;
          await this.prisma.worksheetQuestion.update({
            where: { id: question.id },
            data: { metadata: meta as Prisma.InputJsonValue },
          });
          continue;
        }

        const described = await this.corrector.describeDiagrams({
          images,
          maxRetries: 2,
          subject: correctorSubject(assignment?.classRoom?.subject),
        });
        const captions = (described.items ?? [])
          .filter((item) => item.status === 'ready' && item.diagramText?.trim())
          .map((item) => item.diagramText.trim());
        const combined =
          described.combinedText?.trim() || captions.join('\n\n');

        if (Array.isArray(meta.diagrams) && meta.diagrams.length) {
          meta.diagrams = meta.diagrams.map((raw, index) => {
            const diagram = { ...((raw ?? {}) as Record<string, unknown>) };
            const item = described.items?.[index];
            if (item?.status === 'ready' && item.diagramText?.trim()) {
              diagram.diagramText = item.diagramText.trim();
            }
            return diagram;
          });
        }
        meta.diagramText = combined || null;
        meta.diagramTextStatus = combined ? 'ready' : 'failed';
        await this.prisma.worksheetQuestion.update({
          where: { id: question.id },
          data: { metadata: meta as Prisma.InputJsonValue },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `Diagram describe failed for question ${question.id} on assignment ${assignmentId}: ${message}`,
        );
        meta.diagramTextStatus = 'failed';
        await this.prisma.worksheetQuestion.update({
          where: { id: question.id },
          data: { metadata: meta as Prisma.InputJsonValue },
        });
      }
    }
  }

  private async runSolvePass(assignmentId: string): Promise<number> {
    const assignment = await this.prisma.classAssignment.findUnique({
      where: { id: assignmentId },
      include: {
        classRoom: { select: { gradeLevel: true, subject: true } },
        worksheetDraft: {
          include: { questions: { orderBy: { position: 'asc' } } },
        },
      },
    });
    const questions = assignment?.worksheetDraft?.questions ?? [];
    const unsolved = questions.filter(
      (question) => question.solution == null && !isExamHeaderPrompt(question.prompt),
    );
    if (!unsolved.length) return 0;

    const classLevel = gradeLevelToClassNumber(assignment?.classRoom?.gradeLevel);
    const marksByQuestionId = new Map(
      unsolved.map((question) => [question.id, question.marks ?? 1]),
    );
    const assembled = buildGradingSetupFromWorksheetQuestions(
      unsolved,
      marksByQuestionId,
      classLevel,
      correctorSubject(assignment?.classRoom?.subject),
    );
    const setup: CorrectorGradingSetup = {
      ...assembled,
      questions: assembled.questions.map((item, index) => {
        const metadata = (unsolved[index]?.metadata ?? {}) as Record<string, unknown>;
        const caption = collectReadyDiagramCaption(metadata);
        return {
          ...item,
          question: appendDiagramCaptionToStem(item.question, caption),
        };
      }),
    };

    this.logger.log(
      `Solving ${unsolved.length} question(s) for assignment ${assignmentId}`,
    );
    const solutions = await this.corrector.solveQuestions(setup);
    const solutionByNumber = new Map(solutions.map((item) => [item.questionNumber, item]));

    let stored = 0;
    let incomplete = 0;
    for (const question of unsolved) {
      const solved = solutionByNumber.get(questionNumberForWorksheetQuestion(question));
      const normalized = solved ? normalizeModelSolution(solved) : null;
      if (!normalized) {
        incomplete += 1;
        this.logger.warn(
          `Incomplete solution for Q${questionNumberForWorksheetQuestion(question)} on assignment ${assignmentId}` +
            (solved ? ' (normalize produced no usable steps)' : ' (missing from Corrector)'),
        );
        continue;
      }
      stored += 1;
      await this.prisma.worksheetQuestion.update({
        where: { id: question.id },
        data: {
          solution: {
            solution: normalized.solution ?? null,
            steps: normalized.steps,
            finalAnswer: normalized.finalAnswer ?? null,
            keyIdea: normalized.keyIdea ?? null,
          } as unknown as Prisma.InputJsonValue,
          ...(question.answer?.trim() || !normalized.finalAnswer
            ? {}
            : { answer: normalized.finalAnswer }),
        },
      });
    }
    this.logger.log(
      `Stored ${stored}/${unsolved.length} solution(s) for assignment ${assignmentId}` +
        (incomplete ? ` (${incomplete} incomplete/skipped)` : ''),
    );
    return incomplete;
  }

  private async patchSolutionsStatus(
    assignmentId: string,
    update: { status: 'pending' | 'ready' | 'failed'; error?: string | null },
  ): Promise<void> {
    const assignment = await this.prisma.classAssignment.findUnique({
      where: { id: assignmentId },
      select: { gradingSetup: true },
    });
    if (!assignment) return;

    const setup =
      assignment.gradingSetup &&
      typeof assignment.gradingSetup === 'object' &&
      !Array.isArray(assignment.gradingSetup)
        ? { ...(assignment.gradingSetup as Record<string, unknown>) }
        : {};

    const next: Record<string, unknown> = {
      ...setup,
      solutionsStatus: update.status,
    };
    if (update.status === 'ready') {
      next.solutionsStoredAt = new Date().toISOString();
      next.solutionsError = null;
    } else if (update.status === 'failed') {
      next.solutionsError = update.error ?? 'Solve failed';
    } else {
      next.solutionsError = null;
    }

    await this.prisma.classAssignment.update({
      where: { id: assignmentId },
      data: { gradingSetup: next as Prisma.InputJsonValue },
    });
  }

  async gradeSubmission(payload: GradeSubmissionPayload): Promise<void> {
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: { id: payload.submissionId },
      include: {
        student: { select: { id: true, name: true } },
        answerCopies: true,
        assignment: {
          include: {
            classRoom: { select: { gradeLevel: true, subject: true } },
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
    const { setup, questionNumberMap } = sanitizeGradingSetup(rawSetup);
    // Older published setups may omit classLevel — fill from classroom at grade time.
    if (setup.classLevel == null) {
      const fromClassroom = gradeLevelToClassNumber(submission.assignment.classRoom?.gradeLevel);
      if (fromClassroom != null) setup.classLevel = fromClassroom;
    }
    if (!setup.subject) {
      setup.subject = correctorSubject(submission.assignment.classRoom?.subject);
    }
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

      // Backfill model solutions for old assignments or failed publish-time
      // solve jobs. If solving fails, marking proceeds without solutions and
      // the report shows "Solution unavailable" instead of hiding the control.
      let worksheetQuestions = submission.assignment.worksheetDraft?.questions ?? [];
      if (
        worksheetQuestions.some(
          (question) => question.solution == null && !isExamHeaderPrompt(question.prompt),
        )
      ) {
        try {
          await this.solveAssignmentQuestions(submission.assignment.id);
          worksheetQuestions = await this.prisma.worksheetQuestion.findMany({
            where: { worksheetDraftId: submission.assignment.worksheetDraft!.id },
            orderBy: { position: 'asc' },
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `Solution backfill failed for assignment ${submission.assignment.id}; marking without model solutions: ${message}`,
          );
        }
      }

      const questionByNumber = new Map(
        worksheetQuestions.map((q) => [questionNumberForWorksheetQuestion(q), q]),
      );

      // Student-facing stems (no marker captions) + diagram image sources, keyed by
      // worksheet question number. Paper-figure captions stay on diagramCaption.
      const studentFacingPromptByNumber = new Map<string, string>();
      const diagramImageUrlsByNumber = new Map<string, string[]>();

      // Inject stored model solutions into the setup so the marker uses them
      // as the answer key instead of re-deriving the answer per student.
      for (const question of setup.questions) {
        const worksheetNumber = questionNumberMap.get(question.questionNumber) ?? question.questionNumber;
        const worksheetQuestion = questionByNumber.get(worksheetNumber);
        const solution = parseQuestionSolution(worksheetQuestion?.solution);
        if (solution) question.solution = solution;

        // Prefer live worksheet metadata (teacher may attach diagrams after publish-prep),
        // fall back to URLs stored on gradingSetup at publish.
        const liveUrls = worksheetQuestion
          ? collectLiveDiagramUrls(worksheetQuestion.metadata)
          : [];
        const urls = liveUrls.length
          ? liveUrls
          : (question.referenceImageUrls ?? []).filter(Boolean);
        question.referenceImageUrls = urls;
        question.referenceImages = await this.loadReferenceImages(urls);

        const liveMeta = (worksheetQuestion?.metadata ?? {}) as Record<string, unknown>;
        const diagramUrls = liveUrls.length
          ? liveUrls
          : collectDiagramImageUrls(liveMeta);
        if (diagramUrls.length) {
          diagramImageUrlsByNumber.set(worksheetNumber, diagramUrls);
        }

        // Snapshot clean stem for the student report. Captions stay off `question`
        // so homework OCR never sees paper-figure prose as a decoder prior.
        studentFacingPromptByNumber.set(worksheetNumber, (question.question ?? '').trim());

        // Marker/extract/solve still get the caption via a separate field.
        const caption = collectReadyDiagramCaption(liveMeta);
        if (caption) question.diagramCaption = caption;
      }

      const structuredAnswers = parseHomeworkStructuredAnswers(submission.structuredAnswers);
      const result = await this.runCorrectorWithRetry(
        {
          setup,
          candidateId: submission.studentId,
          candidateName: submission.student.name ?? 'Student',
          files,
          uiMcqAnswers: structuredAnswers?.mcq ?? null,
        },
        {
          onEvent: async (event) => {
            if (event.type !== 'stage' && event.type !== 'item_result' && event.type !== 'heartbeat') {
              return;
            }
            const next = gradingProgressFromCorrectorEvent(latestProgress, event, totalQuestions);
            await persistProgress(next);
          },
          onOcrCaptured: async (ocr) => {
            await this.safePersistGradingArtifactsPatch(submission.id, {
              rawAnswerSheetOcr: ocr.text,
              ocrRawText: ocr.rawText,
              ocrLatex: ocr.latex,
              ocrStems: ocr.stems,
              ocrCapturedAt: new Date().toISOString(),
            });
          },
          onExtractCaptured: async (payload) => {
            const now = new Date().toISOString();
            await this.safePersistGradingArtifactsPatch(submission.id, {
              ...(typeof payload.cleanedOcr === 'string'
                ? { cleanedAnswerSheetOcr: payload.cleanedOcr, cleanedOcrCapturedAt: now }
                : {}),
              slices: payload.slices,
              ...(typeof payload.sliceHints === 'string' ? { sliceHints: payload.sliceHints } : {}),
              slicerCapturedAt: now,
              extractedAnswers: normalizeExtractedAnswerArtifacts(payload.items),
              ...(payload.telemetry ? { extractionTelemetry: payload.telemetry } : {}),
              extractCapturedAt: now,
            });
          },
          onMappingCaptured: async (mapping) => {
            await this.safePersistGradingArtifactsPatch(submission.id, {
              questionMapping: normalizeQuestionMappingArtifacts(mapping),
              mappingCapturedAt: new Date().toISOString(),
            });
          },
        },
      );

      const hasAnswerKey = worksheetQuestions.some((q) => q.answer || q.solution);

      const perQuestion: PerQuestionMarking[] = result.items.map((item) => {
        const worksheetNumber = questionNumberMap.get(item.questionNumber) ?? item.questionNumber;
        // Snapshot the model solution so the report stays self-contained even
        // if the worksheet is edited later.
        const modelSolution = parseQuestionSolution(
          questionByNumber.get(worksheetNumber)?.solution,
        );
        const cleanPrompt =
          studentFacingPromptByNumber.get(worksheetNumber)
          ?? item.question;
        const diagramImageUrls = diagramImageUrlsByNumber.get(worksheetNumber);
        return {
          questionNumber: worksheetNumber,
          awardedMarks: item.marking.awardedMarks,
          maxMarks: item.marking.totalMarks,
          prompt: cleanPrompt,
          ...(diagramImageUrls?.length ? { diagramImageUrls } : {}),
          studentWork: item.extracted.studentWork,
          extractedAnswer: item.extracted.studentAnswer,
          markingRationale: item.marking.markingRationale,
          overallFeedback: item.marking.overallFeedback,
          strengths: item.marking.strengths,
          conceptualWeaknesses: item.marking.conceptualWeaknesses,
          improvementFocus: item.marking.improvementFocus,
          modelSolution,
          confidence: item.extracted.extractionConfidence ?? null,
          needsReview: (item.extracted.extractionConfidence ?? 1) < 0.65,
          stepResults: item.marking.stepResults ?? [],
          satisfiedSteps: item.marking.satisfiedSteps ?? [],
          missingSteps: item.marking.missingSteps ?? [],
        };
      });

      const missingSolutions = perQuestion.filter((item) => !item.modelSolution?.steps?.length);
      if (missingSolutions.length) {
        this.logger.warn(
          `Grading completed for submission ${submission.id} with ${missingSolutions.length}/${perQuestion.length} missing modelSolution(s): Q${missingSolutions.map((item) => item.questionNumber).join(', Q')}`,
        );
      }

      const { summary, studentReport } = buildGradingSummary({
        studentName: submission.student.name ?? 'Student',
        assignmentTitle: submission.assignment.title,
        submittedAt: submission.submittedAt,
        autoRelease: submission.assignment.autoReleaseGrades,
        items: perQuestion,
        hasAnswerKey,
        solutionsIncomplete: missingSolutions.length > 0,
      });

      // Extract-stage telemetry rides along in gradingSummary for debugging
      // (which path ran, slice coverage, grounding failures) — no schema change.
      const summaryForStore = result.extractionTelemetry
        ? { ...summary, extraction: result.extractionTelemetry }
        : summary;

      await this.prisma.$transaction(async (tx) => {
        await tx.assignmentQuestionGrade.deleteMany({ where: { submissionId: submission.id } });
        for (const item of result.items) {
          const worksheetNumber = questionNumberMap.get(item.questionNumber) ?? item.questionNumber;
          const worksheetQuestion = questionByNumber.get(worksheetNumber);
          // Snapshot the model solution into the marking JSON (no migration)
          // so the student report can render it without re-reading worksheets.
          const modelSolution = parseQuestionSolution(worksheetQuestion?.solution);
          // Postgres text/json rejects \\u0000; OCR/LLM payloads sometimes include them.
          const cleanPrompt =
            studentFacingPromptByNumber.get(worksheetNumber)
            ?? item.question;
          await tx.assignmentQuestionGrade.create({
            data: stripNullBytesForJson({
              submissionId: submission.id,
              worksheetQuestionId: worksheetQuestion?.id,
              questionNumber: worksheetNumber,
              prompt: cleanPrompt,
              maxMarks: item.marking.totalMarks,
              awardedMarks: item.marking.awardedMarks,
              extractedAnswer: item.extracted.studentAnswer,
              studentWork: item.extracted.studentWork,
              marking: wrapHomeworkEvidenceEnvelope({
                ...(item.marking as Record<string, unknown>),
                modelSolution,
                extractionConfidence: item.extracted.extractionConfidence ?? null,
                hasStudentWork: item.extracted.hasStudentWork,
              }) as unknown as Prisma.InputJsonValue,
              markingSchemaVersion: wrapHomeworkEvidenceEnvelope({}).schemaVersion,
              confidence: item.extracted.extractionConfidence ?? null,
              needsReview: (item.extracted.extractionConfidence ?? 1) < 0.65,
            }),
          });
        }

        const autoRelease = submission.assignment.autoReleaseGrades;
        const existingArtifacts = await tx.assignmentSubmission.findUnique({
          where: { id: submission.id },
          select: { gradingArtifacts: true },
        });
        const markingPrompts = result.items
          .filter((item) => typeof item.renderedPrompt === 'string' && item.renderedPrompt.trim())
          .map((item) => ({
            questionNumber: questionNumberMap.get(item.questionNumber) ?? item.questionNumber,
            prompt: item.renderedPrompt as string,
          }));
        if (result.items.length > 0 && markingPrompts.length === 0) {
          this.logger.warn(
            `renderedPrompt missing on ${result.items.length}/${result.items.length} mark items for submission ${submission.id} — restart corrector if prompts are expected`,
          );
        } else if (markingPrompts.length < result.items.length) {
          this.logger.warn(
            `renderedPrompt missing on ${result.items.length - markingPrompts.length}/${result.items.length} mark items for submission ${submission.id}`,
          );
        }
        const nowIso = new Date().toISOString();
        const gradingArtifacts = mergeGradingArtifacts(existingArtifacts?.gradingArtifacts, {
          markingPrompts,
          promptsCapturedAt: nowIso,
          ...(result.rawAnswerSheetOcr
            ? {
                rawAnswerSheetOcr: result.rawAnswerSheetOcr,
                ocrCapturedAt: nowIso,
              }
            : {}),
          ...(typeof result.cleanedAnswerSheetOcr === 'string'
            ? {
                cleanedAnswerSheetOcr: result.cleanedAnswerSheetOcr,
                cleanedOcrCapturedAt: nowIso,
              }
            : {}),
          ...(result.slices
            ? {
                slices: result.slices,
                slicerCapturedAt: nowIso,
              }
            : {}),
          ...(typeof result.sliceHints === 'string' ? { sliceHints: result.sliceHints } : {}),
          ...(result.extractedAnswers
            ? {
                extractedAnswers: normalizeExtractedAnswerArtifacts(result.extractedAnswers),
                extractCapturedAt: nowIso,
              }
            : {}),
          ...(result.extractionTelemetry
            ? { extractionTelemetry: result.extractionTelemetry }
            : {}),
          ...(result.questionMapping
            ? {
                questionMapping: normalizeQuestionMappingArtifacts(result.questionMapping),
                mappingCapturedAt: nowIso,
              }
            : {}),
          ...(result.ocrRawText ? { ocrRawText: result.ocrRawText } : {}),
          ...(result.ocrLatex ? { ocrLatex: result.ocrLatex } : {}),
          ...(result.ocrStems?.length ? { ocrStems: result.ocrStems } : {}),
        });

        await tx.assignmentSubmission.update({
          where: { id: submission.id },
          data: {
            gradingStatus: AssignmentGradingStatus.COMPLETED,
            gradingProgress: completedGradingProgress() as unknown as Prisma.InputJsonValue,
            marksScored: result.totalAwarded,
            maxMarks: result.totalPossible,
            gradingSummary: stripNullBytesForJson(summaryForStore) as unknown as Prisma.InputJsonValue,
            studentReport: stripNullBytesForJson(studentReport) as unknown as Prisma.InputJsonValue,
            gradingArtifacts: gradingArtifacts as unknown as Prisma.InputJsonValue,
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
        items: result.items.map((item) => {
          const worksheetNumber = questionNumberMap.get(item.questionNumber) ?? item.questionNumber;
          return {
            questionNumber: worksheetNumber,
            question: item.question,
            marking: item.marking,
            modelSolution: parseQuestionSolution(questionByNumber.get(worksheetNumber)?.solution),
            extracted: {
              ...item.extracted,
              hasStudentWork: item.extracted.hasStudentWork,
            },
          };
        }),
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
          // Keep the last stage so the UI highlights where grading stopped
          // instead of jumping to "Preparing your graded report".
          gradingProgress: {
            ...latestProgress,
            label: latestProgress.label || 'Grading could not finish',
          } as unknown as Prisma.InputJsonValue,
          gradingSummary: failedSummary as unknown as Prisma.InputJsonValue,
        },
      });
      throw error;
    }
  }

  private async persistGradingArtifactsPatch(
    submissionId: string,
    patch: Partial<GradingArtifacts>,
  ): Promise<void> {
    const current = await this.prisma.assignmentSubmission.findUnique({
      where: { id: submissionId },
      select: { gradingArtifacts: true },
    });
    const next = mergeGradingArtifacts(current?.gradingArtifacts, patch);
    await this.prisma.assignmentSubmission.update({
      where: { id: submissionId },
      data: { gradingArtifacts: next as unknown as Prisma.InputJsonValue },
    });
  }

  /** HITL artifact writes must never fail the student grading path. */
  private async safePersistGradingArtifactsPatch(
    submissionId: string,
    patch: Partial<GradingArtifacts>,
  ): Promise<void> {
    try {
      await this.persistGradingArtifactsPatch(submissionId, patch);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `gradingArtifacts patch skipped for submission ${submissionId}: ${message}`,
      );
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
      || message.includes('429')
      || message.includes('rate limit')
      || message.includes('rate_limit')
      || message.includes('too many requests')
      || message.includes('marking llm rate limited')
    );
  }

  private async loadReferenceImages(
    urls: string[],
  ): Promise<Array<{ mimeType: string; dataBase64: string; label?: string | null }>> {
    const images: Array<{ mimeType: string; dataBase64: string; label?: string | null }> = [];
    for (const url of urls) {
      try {
        const stored = await this.storage.read(url);
        images.push({
          mimeType: stored.contentType ?? guessImageMime(url),
          dataBase64: stored.buffer.toString('base64'),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Failed to load diagram reference ${url}: ${message}`);
      }
    }
    return images;
  }

  private async runCorrectorWithRetry(
    input: Parameters<CorrectorService['markCandidate']>[0],
    options: Parameters<CorrectorService['markCandidate']>[1],
  ) {
    const maxAttempts = 3;
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await this.corrector.markCandidate(input, options);
      } catch (error) {
        lastError = error;
        if (!this.isTransientGradingError(error) || attempt >= maxAttempts) {
          throw error;
        }
        const message = error instanceof Error ? error.message : String(error);
        const rateLimited = /rate limit|rate_limit|too many requests|429/i.test(message);
        const connectionDropped = /fetch failed|econnreset|aborted|timed out|timeout/i.test(
          message,
        );
        // Long cool-down between full pipeline retries — in-request LLM backoff
        // is intentionally short so the HTTP call does not get aborted.
        const delayMs = rateLimited || connectionDropped ? 90_000 : 5_000;
        this.logger.warn(
          `Transient corrector failure for ${input.candidateId} `
          + `(attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms: ${message}`,
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    throw lastError;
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

function collectLiveDiagramUrls(metadata: unknown): string[] {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return [];
  const meta = metadata as Record<string, unknown>;
  const urls: string[] = [];
  if (Array.isArray(meta.diagramImageUrls)) {
    for (const raw of meta.diagramImageUrls) {
      if (typeof raw === 'string' && raw.trim()) urls.push(raw.trim());
    }
  }
  if (Array.isArray(meta.diagrams)) {
    for (const raw of meta.diagrams) {
      const diagram = (raw ?? {}) as Record<string, unknown>;
      if (typeof diagram.diagramImageUrl === 'string' && diagram.diagramImageUrl.trim()) {
        urls.push(diagram.diagramImageUrl.trim());
      }
    }
  }
  return [...new Set(urls)];
}

function guessImageMime(url: string): string {
  const lower = url.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function normalizeExtractedAnswerArtifacts(items: unknown[]): ExtractedAnswerArtifact[] {
  return items
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      const questionNumber =
        typeof row.questionNumber === 'string'
          ? row.questionNumber
          : typeof row.questionNumber === 'number'
            ? String(row.questionNumber)
            : null;
      if (!questionNumber) return null;
      const item: ExtractedAnswerArtifact = { questionNumber };
      if (typeof row.questionLabel === 'string') item.questionLabel = row.questionLabel;
      if (row.studentWork === null || typeof row.studentWork === 'string') {
        item.studentWork = row.studentWork as string | null;
      }
      if (row.studentAnswer === null || typeof row.studentAnswer === 'string') {
        item.studentAnswer = row.studentAnswer as string | null;
      }
      if (typeof row.hasStudentWork === 'boolean') item.hasStudentWork = row.hasStudentWork;
      const confidence = row.confidence ?? row.extractionConfidence;
      if (confidence === null || typeof confidence === 'number') {
        item.confidence = confidence as number | null;
      }
      return item;
    })
    .filter((entry): entry is ExtractedAnswerArtifact => entry != null);
}

function normalizeQuestionMappingArtifacts(
  items: QuestionMappingItem[],
): QuestionMappingArtifact[] {
  const out: QuestionMappingArtifact[] = [];
  for (const row of items) {
    if (!row || typeof row.questionNumber !== 'string') continue;
    const item: QuestionMappingArtifact = {
      questionNumber: row.questionNumber,
      matchedBy: typeof row.matchedBy === 'string' ? row.matchedBy : null,
      hasStudentWork: row.hasStudentWork === true,
      noAttempt: row.noAttempt === true,
    };
    if (row.extractionConfidence === null || typeof row.extractionConfidence === 'number') {
      item.extractionConfidence = row.extractionConfidence ?? null;
    }
    if (row.studentWork === null || typeof row.studentWork === 'string') {
      item.studentWork = row.studentWork ?? null;
    }
    if (row.studentAnswer === null || typeof row.studentAnswer === 'string') {
      item.studentAnswer = row.studentAnswer ?? null;
    }
    if (row.ocrSliceText === null || typeof row.ocrSliceText === 'string') {
      item.ocrSliceText = row.ocrSliceText ?? null;
    }
    out.push(item);
  }
  return out;
}
