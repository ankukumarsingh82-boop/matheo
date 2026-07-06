import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  AssessmentStatus,
  AssessmentType,
  ErrorCode,
  Prisma,
} from '@prisma/client';
import { AttemptsService } from '../attempts/attempts.service';
import { MathHelperService } from '../math-helper/math-helper.service';
import { WeeklyReportService } from '../reports/weekly-report.service';
import { ChapterTestDto, WeeklyAssessmentDto } from '../math-helper/dto/assessment.dto';
import { SessionContext } from '../../common/enums/session-context.enum';
import { AssessmentsRepository } from './assessments.repository';
import { SubmitAssessmentAnswerDto } from './dto/submit-assessment-answer.dto';
import {
  AssessmentGeneratorResponse,
  isoWeekAndStart,
  optionLetter,
  resolveCorrectOptionIndex,
  sanitizeQuestionForClient,
} from './assessment.util';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

const MAX_MCQ_ATTEMPTS = 3;
const MAX_DESCRIPTIVE_HINTS = 3;

@Injectable()
export class AssessmentsService {
  constructor(
    private readonly repo: AssessmentsRepository,
    private readonly mathHelper: MathHelperService,
    private readonly attempts: AttemptsService,
    private readonly weeklyReports: WeeklyReportService,
    private readonly events: EventEmitter2,
    private readonly prisma: PrismaService,
  ) {}

  async createChapterTest(userId: string, dto: ChapterTestDto) {
    const raw = (await this.mathHelper.chapterTest(userId, dto)) as AssessmentGeneratorResponse;
    return this.persistAndFormat(userId, AssessmentType.CHAPTER_TEST, raw);
  }

  async createWeeklyTest(userId: string, dto: WeeklyAssessmentDto) {
    try {
      const raw = (await this.mathHelper.weekly(userId, dto)) as AssessmentGeneratorResponse;
      return this.persistAndFormat(userId, AssessmentType.WEEKLY_ADAPTIVE, raw);
    } catch (err: unknown) {
      const message =
        err instanceof HttpException
          ? String((err.getResponse() as { message?: string })?.message ?? err.message)
          : err instanceof Error
            ? err.message
            : String(err);
      if (
        message.toLowerCase().includes('weak') ||
        message.toLowerCase().includes('insufficient')
      ) {
        const { session } = await this.repo.persistGeneratedSession(
          userId,
          AssessmentType.WEEKLY_ADAPTIVE,
          {
            assessmentType: 'WEEKLY_ADAPTIVE',
            title: 'Weekly adaptive test',
            classLevel: dto.classLevel ?? 12,
            durationMinutes: 30,
            questionCount: 0,
            adaptiveBasis: { insufficient_data: true, reason: message },
            revisionFocus: [],
            questions: [],
          },
          { insufficientData: true },
        );
        return {
          sessionId: session.id,
          assessmentType: session.assessmentType,
          title: session.title,
          status: session.status,
          insufficientData: true,
          questions: [],
        };
      }
      throw err;
    }
  }

  private async persistAndFormat(
    userId: string,
    type: AssessmentType,
    raw: AssessmentGeneratorResponse,
  ) {
    const { session, questions } = await this.repo.persistGeneratedSession(userId, type, raw);
    return {
      sessionId: session.id,
      assessmentType: session.assessmentType,
      title: session.title,
      classLevel: session.classLevel,
      chapterCode: session.chapterCode,
      durationMinutes: session.durationMinutes,
      questionCount: session.questionCount,
      adaptiveBasis: session.adaptiveBasis,
      revisionFocus: session.revisionFocus,
      status: session.status,
      timeLimitSec: session.timeLimitSec,
      timedMode: session.timedMode,
      insufficientData: session.insufficientData,
      questions,
    };
  }

  async getSession(userId: string, sessionId: string) {
    const data = await this.repo.getSessionForUser(sessionId, userId, true);
    if (!data) throw new NotFoundException('Assessment session not found');
    return data;
  }

  async startSession(userId: string, sessionId: string) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) throw new NotFoundException('Assessment session not found');
    if (session.insufficientData) {
      throw new BadRequestException('Cannot start — insufficient weak-concept data for weekly test');
    }
    if (session.status === AssessmentStatus.GRADED || session.status === AssessmentStatus.SUBMITTED) {
      throw new BadRequestException('Assessment already submitted');
    }

    await this.repo.markStarted(sessionId, userId);
    await this.repo.createLearningEvent(userId, 'assessment.started', 'assessment_session', sessionId, {
      assessmentType: session.assessmentType,
      chapterCode: session.chapterCode,
    });

    return this.getSession(userId, sessionId);
  }

  async requestHint(userId: string, sessionId: string, questionIndex: number) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) throw new NotFoundException('Assessment session not found');
    if (
      session.status !== AssessmentStatus.IN_PROGRESS &&
      session.status !== AssessmentStatus.GENERATED
    ) {
      throw new BadRequestException('Assessment is not active');
    }

    const question = await this.repo.getQuestionWithProblem(sessionId, questionIndex);
    if (!question) throw new NotFoundException('Question not found');
    if (question.questionType !== 'FREE_RESPONSE') {
      throw new BadRequestException('Hints are only available for descriptive questions.');
    }

    const hints = Array.isArray(question.hints) ? (question.hints as string[]) : [];
    const used = await this.repo.countHintViews(sessionId, questionIndex, userId);
    if (used >= MAX_DESCRIPTIVE_HINTS || used >= hints.length) {
      throw new BadRequestException('No more hints available for this question.');
    }

    const hint = hints[used] ?? hints[hints.length - 1] ?? 'Review the key concept for this question.';
    await this.repo.createLearningEvent(userId, 'assessment.hint_viewed', 'assessment_session', sessionId, {
      questionIndex,
      hintNo: used + 1,
      hint,
    });

    const hintsUsed = used + 1;
    return {
      hint,
      hintNo: hintsUsed,
      hintsUsed,
      maxHints: Math.min(MAX_DESCRIPTIVE_HINTS, hints.length || MAX_DESCRIPTIVE_HINTS),
      penaltyNote: 'Using a hint means this question will not earn marks, even if your answer is correct.',
    };
  }

  /** Descriptive questions with hints used do not earn marks when correct. */
  private questionScorePoints(
    attempt: { isCorrect: boolean; hintCount: number; hintUsed: boolean; skipped: boolean },
    questionType: string,
  ): number {
    if (attempt.skipped || !attempt.isCorrect) return 0;
    if (questionType === 'FREE_RESPONSE' && (attempt.hintCount > 0 || attempt.hintUsed)) return 0;
    return 1;
  }

  async submitAnswer(userId: string, sessionId: string, dto: SubmitAssessmentAnswerDto) {
    const ctx = await this.prepareAnswerContext(userId, sessionId, dto.questionIndex);
    const { session, question, attemptNo, hints, isRetry } = ctx;

    if (dto.skipped) {
      const attempt = await this.attempts.create(userId, {
        problemId: question.problemId,
        answer: '',
        durationSec: dto.durationSec ?? 0,
        context: SessionContext.ASSESSMENT,
        assessmentSessionId: sessionId,
        assessmentQuestionId: question.id,
        questionIndex: dto.questionIndex,
        attemptNo,
        skipped: true,
        hintUsed: isRetry,
        hintCount: isRetry ? attemptNo - 1 : 0,
        confidence: dto.confidence,
        deviceType: dto.deviceType,
        timeOfDay: dto.timeOfDay,
        isCorrectOverride: false,
        errorCodesOverride: [ErrorCode.OTHER],
      });
      return {
        ...attempt,
        locked: true,
        attemptNo,
        maxAttempts: MAX_MCQ_ATTEMPTS,
      };
    }

    if (question.questionType === 'MCQ') {
      return this.submitMcqAnswer(userId, session, question, dto, attemptNo, hints, isRetry);
    }
    throw new BadRequestException(
      'Descriptive answers are graded when you submit the full test. Use Submit test at the bottom.',
    );
  }

  async submitAnswerWithFiles(
    userId: string,
    sessionId: string,
    files: Express.Multer.File[],
    dto: SubmitAssessmentAnswerDto,
  ) {
    if (!files?.length) {
      throw new BadRequestException('At least one photo or PDF is required.');
    }

    const ctx = await this.prepareAnswerContext(userId, sessionId, dto.questionIndex);
    const { session, question, attemptNo, hints, isRetry } = ctx;

    if (question.questionType !== 'FREE_RESPONSE') {
      throw new BadRequestException('File upload is only supported for descriptive questions.');
    }

    const hintsUsed = await this.repo.countHintViews(sessionId, dto.questionIndex, userId);
    const gradedDto = { ...dto, hintsUsed };

    const ocrResult = await this.mathHelper.ocrMarkKnownQuestion(userId, files, {
      classLevel: session.classLevel,
      question: question.body,
      studentAnswer: dto.studentWork?.trim() || undefined,
    });

    const studentWork = (
      ocrResult.extracted?.studentWork?.trim()
      || ocrResult.extracted?.studentAnswer?.trim()
      || dto.studentWork?.trim()
      || ''
    );
    if (!studentWork) {
      throw new BadRequestException(
        'Could not read your solution from the upload. Try clearer photos or add a typed answer.',
      );
    }

    return this.recordFreeResponseAttempt(
      userId,
      session,
      question,
      gradedDto,
      attemptNo,
      hints,
      isRetry,
      studentWork,
      ocrResult.response,
      ocrResult.errorCodes,
    );
  }

  async gradeDescriptiveQuestion(
    userId: string,
    sessionId: string,
    draft: {
      questionIndex: number;
      studentWork?: string;
      hintsUsed?: number;
      durationSec?: number;
    },
  ) {
    const studentWork = draft.studentWork?.trim();
    if (!studentWork) return null;

    const ctx = await this.prepareAnswerContext(userId, sessionId, draft.questionIndex);
    const { session, question, attemptNo, hints, isRetry } = ctx;
    if (question.questionType !== 'FREE_RESPONSE') {
      throw new BadRequestException('Only descriptive questions can be graded in batch.');
    }
    if (attemptNo > 1) return null;

    const hintsUsed = await this.repo.countHintViews(sessionId, draft.questionIndex, userId);
    const dto: SubmitAssessmentAnswerDto = {
      questionIndex: draft.questionIndex,
      studentWork,
      hintsUsed,
      durationSec: draft.durationSec,
    };

    return this.submitFreeResponseAnswer(
      userId,
      session,
      question,
      dto,
      attemptNo,
      hints,
      isRetry,
    );
  }

  private async prepareAnswerContext(
    userId: string,
    sessionId: string,
    questionIndex: number,
  ) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) throw new NotFoundException('Assessment session not found');
    if (
      session.status !== AssessmentStatus.IN_PROGRESS &&
      session.status !== AssessmentStatus.GENERATED
    ) {
      throw new BadRequestException('Assessment is not active');
    }
    if (session.status === AssessmentStatus.GENERATED) {
      await this.repo.markStarted(sessionId, userId);
    }

    const question = await this.repo.getQuestionWithProblem(sessionId, questionIndex);
    if (!question) throw new NotFoundException('Question not found');
    if (!question.problemId) throw new BadRequestException('Question not materialized');

    const priorCount = await this.repo.countAttempts(sessionId, questionIndex, userId);
    const attemptNo = priorCount + 1;
    if (attemptNo > MAX_MCQ_ATTEMPTS && question.questionType === 'MCQ') {
      throw new BadRequestException('Maximum attempts reached for this question');
    }

    const hints = Array.isArray(question.hints) ? (question.hints as string[]) : [];
    const isRetry = attemptNo > 1;

    return { session, question, attemptNo, hints, isRetry };
  }

  private async submitMcqAnswer(
    userId: string,
    session: { id: string; classLevel: number },
    question: Awaited<ReturnType<AssessmentsRepository['getQuestionWithProblem']>>,
    dto: SubmitAssessmentAnswerDto,
    attemptNo: number,
    hints: string[],
    isRetry: boolean,
  ) {
    if (!question?.problem) throw new BadRequestException('Invalid question');
    const options = Array.isArray(question.options) ? (question.options as string[]) : [];
    if (dto.choiceIndex == null || dto.choiceIndex < 0 || dto.choiceIndex >= options.length) {
      throw new BadRequestException('choiceIndex is required for MCQ');
    }

    const step = question.problem.steps[0];
    const choice = step?.choices.find((c) => c.choiceIndex === dto.choiceIndex! + 1);
    if (!choice) throw new BadRequestException('Invalid choice');

    const attempt = await this.attempts.create(userId, {
      problemId: question.problemId!,
      choiceId: choice.id,
      durationSec: dto.durationSec ?? 0,
      context: SessionContext.ASSESSMENT,
      assessmentSessionId: session.id,
      assessmentQuestionId: question.id,
      questionIndex: dto.questionIndex,
      attemptNo,
      markedForReview: dto.markedForReview === true,
      hintUsed: isRetry,
      hintCount: isRetry ? attemptNo - 1 : 0,
      confidence: dto.confidence,
      deviceType: dto.deviceType,
      timeOfDay: dto.timeOfDay,
      assessmentIsRetry: isRetry,
    });

    const locked = attempt.isCorrect || attemptNo >= MAX_MCQ_ATTEMPTS;
    let hintTier: string | null = null;
    let solutionReveal: unknown = null;

    if (!attempt.isCorrect && attemptNo < MAX_MCQ_ATTEMPTS) {
      hintTier = hints[attemptNo - 1] ?? hints[0] ?? 'Review the key concept for this question.';
    } else if (!attempt.isCorrect && attemptNo >= MAX_MCQ_ATTEMPTS) {
      solutionReveal = question.solution ?? {
        answer: question.answer,
        explanation: hints.join(' '),
      };
    }

    await this.repo.createLearningEvent(
      userId,
      'assessment.question_submitted',
      'assessment_session',
      session.id,
      {
        questionIndex: dto.questionIndex,
        attemptNo,
        isCorrect: attempt.isCorrect,
        questionType: 'MCQ',
      },
    );

    const correctIdx = resolveCorrectOptionIndex(question.answer, options);

    return {
      ...attempt,
      attemptNo,
      maxAttempts: MAX_MCQ_ATTEMPTS,
      locked,
      hintTier,
      solutionReveal,
      correctOptionIndex: correctIdx,
      correctOptionLetter: optionLetter(correctIdx),
    };
  }

  private async submitFreeResponseAnswer(
    userId: string,
    session: { id: string; classLevel: number },
    question: NonNullable<Awaited<ReturnType<AssessmentsRepository['getQuestionWithProblem']>>>,
    dto: SubmitAssessmentAnswerDto,
    attemptNo: number,
    hints: string[],
    isRetry: boolean,
  ) {
    const studentWork = dto.studentWork?.trim();
    if (!studentWork) throw new BadRequestException('studentWork is required for descriptive questions');

    const evaluation = await this.mathHelper.evaluateWrongNoteAnswer(userId, {
      classLevel: session.classLevel,
      question: question.body,
      studentAnswer: studentWork,
    });

    return this.recordFreeResponseAttempt(
      userId,
      session,
      question,
      dto,
      attemptNo,
      hints,
      isRetry,
      studentWork,
      evaluation.response,
      evaluation.errorCodes,
    );
  }

  private async recordFreeResponseAttempt(
    userId: string,
    session: { id: string; classLevel: number },
    question: NonNullable<Awaited<ReturnType<AssessmentsRepository['getQuestionWithProblem']>>>,
    dto: SubmitAssessmentAnswerDto,
    attemptNo: number,
    hints: string[],
    isRetry: boolean,
    studentWork: string,
    response: {
      isStudentCorrect?: boolean | null;
      steps?: string[];
      stepwiseMarking?: Prisma.InputJsonValue;
      mistakeDiagnosis?: string | null;
      hints?: string[];
      answer?: string;
    },
    errorCodes: ErrorCode[],
  ) {
    const isCorrect = response.isStudentCorrect === true;
    const hintCount = Math.max(0, dto.hintsUsed ?? 0);
    const hintUsed = hintCount > 0;

    const attempt = await this.attempts.create(userId, {
      problemId: question.problemId!,
      answer: studentWork,
      durationSec: dto.durationSec ?? 0,
      context: SessionContext.ASSESSMENT,
      assessmentSessionId: session.id,
      assessmentQuestionId: question.id,
      questionIndex: dto.questionIndex,
      attemptNo,
      markedForReview: dto.markedForReview === true,
      hintUsed,
      hintCount,
      confidence: dto.confidence,
      deviceType: dto.deviceType,
      timeOfDay: dto.timeOfDay,
      stepByStepInput: response.steps ?? undefined,
      isCorrectOverride: isCorrect,
      errorCodesOverride: errorCodes,
      assessmentIsRetry: isRetry,
    });

    const locked = isCorrect || attemptNo >= MAX_MCQ_ATTEMPTS;
    let hintTier: string | null = null;
    let solutionReveal: unknown = null;
    if (!isCorrect && attemptNo < MAX_MCQ_ATTEMPTS) {
      const resp = response as { hints?: string[]; mistakeDiagnosis?: string | null };
      hintTier = hints[attemptNo - 1] ?? hints[0] ?? resp.hints?.[0] ?? null;
    } else if (!isCorrect) {
      solutionReveal = question.solution ?? { steps: response.steps, answer: response.answer };
    }

    await this.repo.createLearningEvent(
      userId,
      'assessment.question_submitted',
      'assessment_session',
      session.id,
      {
        questionIndex: dto.questionIndex,
        attemptNo,
        isCorrect,
        questionType: 'FREE_RESPONSE',
      },
    );

    return {
      ...attempt,
      attemptNo,
      maxAttempts: MAX_MCQ_ATTEMPTS,
      locked,
      hintTier,
      solutionReveal,
      stepwiseMarking: response.stepwiseMarking,
      markingFeedback: (response as { mistakeDiagnosis?: string | null }).mistakeDiagnosis,
    };
  }

  async submitSession(
    userId: string,
    sessionId: string,
    body: {
      durationSec?: number;
      descriptiveAnswers?: Array<{
        questionIndex: number;
        studentWork?: string;
        hintsUsed?: number;
        durationSec?: number;
      }>;
    } = {},
  ) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, userId },
      include: { questions: true, result: true },
    });
    if (!session) throw new NotFoundException('Assessment session not found');
    if (session.result) return this.buildResultResponse(session.id, userId);
    if (session.insufficientData) throw new BadRequestException('Cannot submit insufficient-data session');

    if (session.status === AssessmentStatus.GENERATED) {
      await this.repo.markStarted(sessionId, userId);
    }

    if (body.descriptiveAnswers?.length) {
      for (const draft of body.descriptiveAnswers) {
        try {
          await this.gradeDescriptiveQuestion(userId, sessionId, draft);
        } catch (err) {
          if (err instanceof BadRequestException) throw err;
          const message = err instanceof Error ? err.message : String(err);
          throw new BadRequestException(`Could not grade Q${draft.questionIndex + 1}: ${message}`);
        }
      }
    }

    const sessionRefreshed = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, userId },
      include: { questions: true, result: true },
    });
    if (!sessionRefreshed) throw new NotFoundException('Assessment session not found');

    const firstAttempts = await this.repo.getFirstAttempts(sessionId, userId);
    const allAttempts = await this.repo.getAllAttempts(sessionId, userId);
    const maxScore = sessionRefreshed.questions.length;

    let firstAttemptScore = 0;
    let bestScore = 0;
    let easyCorrect = 0;
    let mediumCorrect = 0;
    let hardCorrect = 0;
    let questionsSkipped = 0;
    const conceptScores: Record<string, { correct: number; total: number }> = {};
    const errorBreakdown: Record<string, number> = {};

    for (const q of sessionRefreshed.questions) {
      const first = firstAttempts.get(q.questionIndex);
      if (!first) {
        questionsSkipped += 1;
        continue;
      }
      if (first.skipped) {
        questionsSkipped += 1;
        continue;
      }
      const points = this.questionScorePoints(first, q.questionType);
      if (points > 0) {
        firstAttemptScore += points;
        if (q.difficultyLevel <= 2) easyCorrect += 1;
        else if (q.difficultyLevel >= 4) hardCorrect += 1;
        else mediumCorrect += 1;
      }
      for (const code of q.conceptCodes) {
        if (!conceptScores[code]) conceptScores[code] = { correct: 0, total: 0 };
        conceptScores[code].total += 1;
        if (points > 0) conceptScores[code].correct += 1;
      }
      for (const code of first.errorCodes) {
        errorBreakdown[code] = (errorBreakdown[code] ?? 0) + 1;
      }
    }

    const bestByQuestion = new Map<number, boolean>();
    for (const a of allAttempts) {
      if (a.questionIndex == null) continue;
      if (a.isCorrect) bestByQuestion.set(a.questionIndex, true);
      else if (!bestByQuestion.has(a.questionIndex)) bestByQuestion.set(a.questionIndex, false);
    }
    bestScore = [...bestByQuestion.values()].filter(Boolean).length;

    const durationSec = body.durationSec ?? 0;
    const overTimeSec = Math.max(0, durationSec - session.timeLimitSec);
    const accuracyPct = maxScore === 0 ? 0 : Math.round((firstAttemptScore / maxScore) * 1000) / 10;

    const conceptScoresPct: Record<string, number> = {};
    for (const [code, v] of Object.entries(conceptScores)) {
      conceptScoresPct[code] = v.total === 0 ? 0 : Math.round((v.correct / v.total) * 100) / 100;
    }

    const weakConcepts = Object.entries(conceptScoresPct)
      .filter(([, pct]) => pct < 0.6)
      .map(([code]) => code);

    await this.repo.createResult({
      session: { connect: { id: sessionId } },
      user: { connect: { id: userId } },
      score: firstAttemptScore,
      maxScore,
      accuracyPct,
      durationSec,
      overTimeSec,
      questionsAttempted: firstAttempts.size,
      questionsSkipped,
      easyCorrect,
      mediumCorrect,
      hardCorrect,
      conceptScores: conceptScoresPct as Prisma.InputJsonValue,
      errorBreakdown: errorBreakdown as Prisma.InputJsonValue,
      firstAttemptScore,
      bestScore,
      gradingSource: 'rule',
    });

    await this.repo.markSubmitted(sessionId, userId);
    await this.repo.markGraded(sessionId);

    await this.repo.createLearningEvent(userId, 'assessment.submitted', 'assessment_session', sessionId, {
      score: firstAttemptScore,
      maxScore,
      weakConcepts,
    });

    this.events.emit('assessment.completed', {
      userId,
      sessionId,
      assessmentType: sessionRefreshed.assessmentType,
      weakConcepts,
      isoWeek: sessionRefreshed.isoWeek,
    });

    if (sessionRefreshed.assessmentType === AssessmentType.WEEKLY_ADAPTIVE && sessionRefreshed.isoWeek) {
      await this.syncWeeklyReportWeakConcepts(userId, weakConcepts, sessionRefreshed.weekStart ?? undefined);
    }

    return this.buildResultResponse(sessionId, userId);
  }

  private async syncWeeklyReportWeakConcepts(
    userId: string,
    weakConceptCodes: string[],
    weekStart?: Date,
  ) {
    if (!weakConceptCodes.length) return;
    const concepts = await this.prisma.concept.findMany({
      where: { code: { in: weakConceptCodes } },
      select: { id: true },
    });
    const conceptIds = concepts.map((c) => c.id);
    if (!conceptIds.length) return;

    const { isoWeek, weekStart: computedStart } = isoWeekAndStart(weekStart ?? new Date());

    const existing = await this.prisma.weeklyReport.findUnique({
      where: { userId_isoWeek: { userId, isoWeek } },
    });
    if (existing) {
      const merged = [...new Set([...existing.weakConcepts, ...conceptIds])];
      await this.prisma.weeklyReport.update({
        where: { id: existing.id },
        data: { weakConcepts: merged },
      });
    } else {
      await this.weeklyReports.generate(userId, { weekStart: weekStart ?? computedStart });
      const report = await this.prisma.weeklyReport.findUnique({
        where: { userId_isoWeek: { userId, isoWeek } },
      });
      if (report) {
        await this.prisma.weeklyReport.update({
          where: { id: report.id },
          data: { weakConcepts: [...new Set([...report.weakConcepts, ...conceptIds])] },
        });
      }
    }
  }

  async getResult(userId: string, sessionId: string) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) throw new NotFoundException('Assessment session not found');
    return this.buildResultResponse(sessionId, userId);
  }

  private async buildResultResponse(sessionId: string, userId: string) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, userId },
      include: {
        result: true,
        questions: { orderBy: { questionIndex: 'asc' } },
      },
    });
    if (!session?.result) throw new NotFoundException('Result not found');

    const firstAttempts = await this.repo.getFirstAttempts(sessionId, userId);
    const breakdown = session.questions.map((q) => {
      const a = firstAttempts.get(q.questionIndex);
      const points = a ? this.questionScorePoints(a, q.questionType) : 0;
      return {
        questionIndex: q.questionIndex,
        questionType: q.questionType,
        conceptCodes: q.conceptCodes,
        isCorrect: a?.isCorrect ?? false,
        skipped: a?.skipped ?? true,
        errorCodes: a?.errorCodes ?? [],
        hintsUsed: a?.hintCount ?? 0,
        pointsAwarded: points,
        hintPenaltyApplied: (a?.hintCount ?? 0) > 0 && (a?.isCorrect ?? false),
      };
    });

    return {
      sessionId: session.id,
      assessmentType: session.assessmentType,
      title: session.title,
      chapterCode: session.chapterCode,
      status: session.status,
      result: session.result,
      breakdown,
    };
  }

  async recordEvent(
    userId: string,
    sessionId: string,
    eventType: string,
    payload: Record<string, unknown> = {},
  ) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) throw new NotFoundException('Assessment session not found');
    if (!eventType.startsWith('assessment.')) {
      throw new ForbiddenException('Invalid assessment event type');
    }
    return this.repo.createLearningEvent(
      userId,
      eventType,
      'assessment_session',
      sessionId,
      payload,
    );
  }
}
