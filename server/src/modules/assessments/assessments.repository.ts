import { Injectable } from '@nestjs/common';
import {
  AssessmentStatus,
  AssessmentType,
  Difficulty,
  GradeLevel,
  Prisma,
  StepType,
} from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ConceptResolverService } from '../../common/curriculum/concept-resolver.service';
import { LearningEventsService } from '../learning-events/learning-events.service';
import {
  AssessmentGeneratorResponse,
  AssessmentQuestionPayload,
  difficultyFromLevel,
  isoWeekAndStart,
  resolveCorrectOptionIndex,
  sanitizeQuestionForClient,
} from './assessment.util';

@Injectable()
export class AssessmentsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conceptResolver: ConceptResolverService,
    private readonly learningEvents: LearningEventsService,
  ) {}

  async persistGeneratedSession(
    userId: string,
    assessmentType: AssessmentType,
    payload: AssessmentGeneratorResponse,
    opts: { insufficientData?: boolean } = {},
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { tenantId: true },
    });
    const classLevel = payload.classLevel ?? 12;
    const timeLimitSec = (payload.durationMinutes ?? 30) * 60;
    const weeklyMeta =
      assessmentType === AssessmentType.WEEKLY_ADAPTIVE
        ? isoWeekAndStart()
        : { isoWeek: null as string | null, weekStart: null as Date | null };

    const session = await this.prisma.assessmentSession.create({
      data: {
        userId,
        tenantId: user?.tenantId ?? null,
        assessmentType,
        chapterCode: payload.chapterCode ?? null,
        classLevel,
        title: payload.title,
        durationMinutes: payload.durationMinutes,
        questionCount: payload.questionCount,
        adaptiveBasis: (payload.adaptiveBasis ?? {}) as Prisma.InputJsonValue,
        revisionFocus: (payload.revisionFocus ?? []) as Prisma.InputJsonValue,
        status: opts.insufficientData
          ? AssessmentStatus.INSUFFICIENT_DATA
          : AssessmentStatus.GENERATED,
        timeLimitSec,
        timedMode: true,
        insufficientData: opts.insufficientData ?? false,
        isoWeek: weeklyMeta.isoWeek,
        weekStart: weeklyMeta.weekStart,
      },
    });

    if (opts.insufficientData || !payload.questions?.length) {
      return { session, questions: [] as ReturnType<typeof sanitizeQuestionForClient>[] };
    }

    const createdQuestions = [];
    for (let i = 0; i < payload.questions.length; i++) {
      const q = payload.questions[i];
      const problemId = await this.materializeQuestion(userId, classLevel, q, assessmentType);
      const row = await this.prisma.assessmentQuestion.create({
        data: {
          sessionId: session.id,
          questionIndex: i,
          sourceQuestionId: q.questionId,
          problemId,
          questionType: q.questionType,
          body: q.body,
          answer: q.answer ?? null,
          options: q.options ? (q.options as Prisma.InputJsonValue) : undefined,
          difficultyLevel: q.difficultyLevel ?? 3,
          conceptCodes: q.conceptCodes ?? [],
          estimatedTimeSec: q.estimatedTimeSec ?? 60,
          hints: (q.hints ?? []) as Prisma.InputJsonValue,
          solution: q.solution ? (q.solution as Prisma.InputJsonValue) : undefined,
        },
      });
      createdQuestions.push(sanitizeQuestionForClient(row));
    }

    return { session, questions: createdQuestions };
  }

  async materializeQuestion(
    userId: string,
    classLevel: number,
    question: AssessmentQuestionPayload,
    assessmentType: AssessmentType,
  ): Promise<string | null> {
    const sourceLabel =
      assessmentType === AssessmentType.CHAPTER_TEST
        ? `AI Chapter Test · Class ${classLevel}`
        : `AI Weekly Test · Class ${classLevel}`;

    const resolution = await this.conceptResolver.resolve({
      userId,
      classLevel,
      chapterCode: question.chapterCode ?? null,
      conceptCodes: question.conceptCodes ?? [],
      question: question.body,
      answer: question.answer,
      explanation: question.solution,
    });

    let unitId = resolution.unitId;
    if (!unitId) {
      const fallback = await this.prisma.unit.upsert({
        where: { name: 'CBSE Assessment Questions' },
        update: {},
        create: {
          name: 'CBSE Assessment Questions',
          order: 998,
          gradeLevels: [`CLASS_${classLevel}` as GradeLevel],
        },
        select: { id: true },
      });
      unitId = fallback.id;
    }

    const level = question.difficultyLevel ?? 3;
    const options = question.options ?? null;
    const correctIdx =
      question.questionType === 'MCQ' && options?.length
        ? resolveCorrectOptionIndex(question.answer, options)
        : 0;
    const canonicalAnswer =
      question.questionType === 'MCQ' && options?.length
        ? options[correctIdx] ?? question.answer ?? ''
        : question.answer ?? '';

    const problem = await this.prisma.problem.create({
      data: {
        source: sourceLabel,
        unitId,
        subUnitId: resolution.subUnitId,
        difficulty: difficultyFromLevel(level),
        body: question.body,
        answer: canonicalAnswer,
        difficultyLevel: level,
        expectedTimeSec: question.estimatedTimeSec ?? 60,
        expectedSolutionSteps: question.solution
          ? (question.solution as Prisma.InputJsonValue)
          : undefined,
        conceptLessonId: resolution.lesson?.id ?? null,
        concepts:
          resolution.concepts.length > 0
            ? {
                create: resolution.concepts.map((c) => ({
                  conceptId: c.id,
                  weight: 1,
                })),
              }
            : undefined,
      },
    });

    if (question.questionType === 'MCQ' && options?.length) {
      const step = await this.prisma.problemStep.create({
        data: {
          problemId: problem.id,
          stepIndex: 1,
          stepType: StepType.ANSWER,
          prompt: question.body,
        },
      });
      await this.prisma.problemChoice.createMany({
        data: options.slice(0, 4).map((text, idx) => ({
          stepId: step.id,
          choiceIndex: idx + 1,
          text,
          isCorrect: idx === correctIdx,
        })),
      });
    }

    return problem.id;
  }

  async getSessionForUser(sessionId: string, userId: string, sanitize: boolean) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, userId },
      include: {
        questions: { orderBy: { questionIndex: 'asc' } },
        result: true,
      },
    });
    if (!session) return null;

    const questions = session.questions.map((q) =>
      sanitize
        ? sanitizeQuestionForClient(q)
        : {
            ...sanitizeQuestionForClient(q),
            answer: q.answer,
            hints: q.hints,
            solution: q.solution,
          },
    );

    return {
      sessionId: session.id,
      assessmentType: session.assessmentType,
      chapterCode: session.chapterCode,
      classLevel: session.classLevel,
      title: session.title,
      durationMinutes: session.durationMinutes,
      questionCount: session.questionCount,
      adaptiveBasis: session.adaptiveBasis,
      revisionFocus: session.revisionFocus,
      status: session.status,
      timedMode: session.timedMode,
      timeLimitSec: session.timeLimitSec,
      insufficientData: session.insufficientData,
      isoWeek: session.isoWeek,
      startedAt: session.startedAt,
      submittedAt: session.submittedAt,
      questions,
      result: session.result,
    };
  }

  async markStarted(sessionId: string, userId: string) {
    return this.prisma.assessmentSession.updateMany({
      where: {
        id: sessionId,
        userId,
        status: { in: [AssessmentStatus.GENERATED, AssessmentStatus.IN_PROGRESS] },
      },
      data: {
        status: AssessmentStatus.IN_PROGRESS,
        startedAt: new Date(),
      },
    });
  }

  async markSubmitted(sessionId: string, userId: string) {
    const now = new Date();
    return this.prisma.assessmentSession.updateMany({
      where: { id: sessionId, userId },
      data: {
        status: AssessmentStatus.SUBMITTED,
        submittedAt: now,
      },
    });
  }

  async markGraded(sessionId: string) {
    return this.prisma.assessmentSession.update({
      where: { id: sessionId },
      data: {
        status: AssessmentStatus.GRADED,
        gradedAt: new Date(),
      },
    });
  }

  async createLearningEvent(
    userId: string,
    eventType: string,
    entityType: string,
    entityId: string,
    payload: Record<string, unknown>,
  ) {
    return this.learningEvents.emit({
      userId,
      eventType,
      entityType,
      entityId,
      payload,
    });
  }

  async createResult(data: Prisma.AssessmentResultCreateInput) {
    return this.prisma.assessmentResult.create({ data });
  }

  async getQuestionWithProblem(sessionId: string, questionIndex: number) {
    return this.prisma.assessmentQuestion.findUnique({
      where: { sessionId_questionIndex: { sessionId, questionIndex } },
      include: {
        problem: {
          include: {
            steps: { include: { choices: true }, orderBy: { stepIndex: 'asc' } },
          },
        },
      },
    });
  }

  async countAttempts(sessionId: string, questionIndex: number, userId: string) {
    return this.prisma.attempt.count({
      where: { assessmentSessionId: sessionId, questionIndex, userId },
    });
  }

  async countHintViews(sessionId: string, questionIndex: number, userId: string) {
    const events = await this.prisma.learningEvent.findMany({
      where: {
        userId,
        entityType: 'assessment_session',
        entityId: sessionId,
        eventType: 'assessment.hint_viewed',
      },
      select: { payload: true },
    });
    return events.filter((event) => {
      const payload = event.payload as { questionIndex?: number } | null;
      return payload?.questionIndex === questionIndex;
    }).length;
  }

  async getFirstAttempts(sessionId: string, userId: string) {
    const attempts = await this.prisma.attempt.findMany({
      where: { assessmentSessionId: sessionId, userId },
      orderBy: [{ questionIndex: 'asc' }, { attemptNo: 'asc' }, { createdAt: 'asc' }],
    });
    const byQuestion = new Map<number, (typeof attempts)[0]>();
    for (const a of attempts) {
      if (a.questionIndex == null) continue;
      if (!byQuestion.has(a.questionIndex) && a.attemptNo === 1) {
        byQuestion.set(a.questionIndex, a);
      }
    }
    return byQuestion;
  }

  async getAllAttempts(sessionId: string, userId: string) {
    return this.prisma.attempt.findMany({
      where: { assessmentSessionId: sessionId, userId },
      orderBy: [{ questionIndex: 'asc' }, { attemptNo: 'asc' }],
      include: {
        problem: { select: { difficultyLevel: true } },
      },
    });
  }
}
