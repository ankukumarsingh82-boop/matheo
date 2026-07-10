import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  ErrorCode,
  ErrorType,
  GradeLevel,
  Prisma,
  SessionContext,
} from '@prisma/client';
import { ConceptResolverService } from '../../common/curriculum/concept-resolver.service';
import { difficultyFromLevel } from '../assessments/assessment.util';
import { errorTypeFromErrorCodes } from '../../common/utils/error-classification.util';
import { MASTERY_MODEL_VERSIONS } from '../../common/constants/memory-schema.constants';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { versionedPayload } from './memory-payload.util';
import {
  homeworkEvidenceSignal,
  inferHomeworkErrorCodes,
  wrapHomeworkMarking,
  wrapAnswerCopyMetadata,
  ATTEMPT_OBSERVATION_SCHEMA,
} from './memory-capture.util';
import { LearningCaptureOrchestrator } from './learning-capture.orchestrator';

type GradedQuestionItem = {
  questionNumber: string;
  question: string;
  marking: {
    awardedMarks: number;
    totalMarks: number;
    markingRationale?: string | null;
    overallFeedback?: string | null;
    strengths?: string[] | null;
    conceptualWeaknesses?: Array<{ area?: string; severity?: string }> | null;
    improvementFocus?: string | null;
  };
  extracted: {
    studentAnswer?: string | null;
    studentWork?: string | null;
    extractionConfidence?: number | null;
  };
};

@Injectable()
export class HomeworkCaptureService {
  private readonly logger = new Logger(HomeworkCaptureService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orchestrator: LearningCaptureOrchestrator,
    private readonly conceptResolver: ConceptResolverService,
    private readonly events: EventEmitter2,
  ) {}

  async afterHomeworkGraded(input: {
    submissionId: string;
    studentId: string;
    assignmentTitle: string;
    classLevel?: number | null;
    chapterLabel?: string | null;
    gradeLevel?: GradeLevel | null;
    items: GradedQuestionItem[];
    questionByNumber: Map<string, { id: string; prompt: string; answer: string | null; marks: number | null; metadata?: unknown }>;
    answerCopies?: Array<{ id: string; metadata?: unknown }>;
  }) {
    try {
      await this.prisma.attempt.deleteMany({
        where: { assignmentSubmissionId: input.submissionId },
      });

      const user = await this.prisma.user.findUnique({
        where: { id: input.studentId },
        select: { tenantId: true },
      });

      await this.orchestrator.captureStudentLearningEvent({
        userId: input.studentId,
        source: 'homework',
        eventType: 'homework.graded',
        entityType: 'assignment_submission',
        entityId: input.submissionId,
        tenantId: user?.tenantId ?? null,
        idempotencyKey: `homework-graded:${input.submissionId}`,
        rawPayload: versionedPayload('learningEventPayload', {
          assignmentTitle: input.assignmentTitle,
          questionCount: input.items.length,
        }),
      });

      for (const item of input.items) {
        const worksheetQuestion = input.questionByNumber.get(item.questionNumber);
        if (!worksheetQuestion) continue;

        const maxMarks = item.marking.totalMarks || worksheetQuestion.marks || 1;
        const awardedMarks = item.marking.awardedMarks ?? 0;
        const performanceRatio = maxMarks > 0 ? Math.max(0, Math.min(1, awardedMarks / maxMarks)) : 0;
        const isCorrect = performanceRatio >= 0.85;
        const extractionConfidence = item.extracted.extractionConfidence ?? null;
        const errorCodes = inferHomeworkErrorCodes(item.marking.conceptualWeaknesses ?? undefined);
        const conceptIds = await this.resolveConceptIds(input, worksheetQuestion, item);

        const problemId = await this.materializeHomeworkProblem({
          userId: input.studentId,
          classLevel: input.classLevel ?? null,
          worksheetQuestionId: worksheetQuestion.id,
          prompt: worksheetQuestion.prompt,
          answer: worksheetQuestion.answer,
          marks: worksheetQuestion.marks,
          conceptIds,
        });

        const observationPayload = wrapHomeworkMarking({
          questionNumber: item.questionNumber,
          awardedMarks,
          maxMarks,
          markingRationale: item.marking.markingRationale ?? null,
          overallFeedback: item.marking.overallFeedback ?? null,
          strengths: item.marking.strengths ?? [],
          conceptualWeaknesses: item.marking.conceptualWeaknesses ?? [],
          improvementFocus: item.marking.improvementFocus ?? null,
          modelVersion: MASTERY_MODEL_VERSIONS.conceptTrajectory,
        });

        const attempt = await this.prisma.attempt.upsert({
          where: {
            assignmentSubmissionId_worksheetQuestionId: {
              assignmentSubmissionId: input.submissionId,
              worksheetQuestionId: worksheetQuestion.id,
            },
          },
          update: {
            answer: item.extracted.studentWork ?? item.extracted.studentAnswer ?? '',
            isCorrect,
            performanceRatio,
            extractionConfidence,
            observationSchemaVersion: ATTEMPT_OBSERVATION_SCHEMA,
            observationPayload: observationPayload as Prisma.InputJsonValue,
            errorCodes,
            durationSec: 0,
          },
          create: {
            userId: input.studentId,
            problemId,
            tenantId: user?.tenantId ?? null,
            context: SessionContext.HOMEWORK,
            answer: item.extracted.studentWork ?? item.extracted.studentAnswer ?? '',
            isCorrect,
            durationSec: 0,
            performanceRatio,
            extractionConfidence,
            observationSchemaVersion: ATTEMPT_OBSERVATION_SCHEMA,
            observationPayload: observationPayload as Prisma.InputJsonValue,
            errorCodes,
            assignmentSubmissionId: input.submissionId,
            worksheetQuestionId: worksheetQuestion.id,
          },
        });

        await this.prisma.assignmentQuestionGrade.updateMany({
          where: {
            submissionId: input.submissionId,
            questionNumber: item.questionNumber,
          },
          data: {
            attemptId: attempt.id,
            markingSchemaVersion: observationPayload.schemaVersion,
            marking: observationPayload as unknown as Prisma.InputJsonValue,
          },
        });

        if (!isCorrect && errorCodes.length) {
          await this.prisma.wrongNote.upsert({
            where: { userId_problemId: { userId: input.studentId, problemId } },
            update: {
              occurrences: { increment: 1 },
              errorType: errorTypeFromErrorCodes(errorCodes, ErrorType.OTHER),
              errorCodes,
              insight: item.marking.improvementFocus ?? item.marking.markingRationale ?? '',
            },
            create: {
              userId: input.studentId,
              problemId,
              errorType: errorTypeFromErrorCodes(errorCodes, ErrorType.OTHER),
              errorCodes,
              insight: item.marking.improvementFocus ?? item.marking.markingRationale ?? '',
              status: 'PENDING',
            },
          });
        }

        const signal = homeworkEvidenceSignal(performanceRatio);
        const summary =
          item.marking.markingRationale?.trim() ||
          `Homework Q${item.questionNumber}: ${Math.round(performanceRatio * 100)}% (${awardedMarks}/${maxMarks}).`;

        const embeddings: Array<{ content: string; chunkType: string }> = [];
        for (const weakness of item.marking.conceptualWeaknesses ?? []) {
          const text = [weakness.area, weakness.severity].filter(Boolean).join(' — ');
          if (text.length > 12) embeddings.push({ content: text, chunkType: 'homework_diagnosis' });
        }
        if (item.marking.improvementFocus && item.marking.improvementFocus.length > 12) {
          embeddings.push({ content: item.marking.improvementFocus, chunkType: 'homework_diagnosis' });
        }
        for (const strength of item.marking.strengths ?? []) {
          if (strength.length > 12) embeddings.push({ content: strength, chunkType: 'homework_strength' });
        }

        const { event } = await this.orchestrator.captureStudentLearningEvent({
          userId: input.studentId,
          source: 'homework',
          eventType: 'homework.question_graded',
          entityType: 'attempt',
          entityId: attempt.id,
          tenantId: user?.tenantId ?? null,
          conceptId: conceptIds[0] ?? null,
          idempotencyKey: `homework-q:${input.submissionId}:${worksheetQuestion.id}`,
          rawPayload: versionedPayload('learningEventPayload', {
            submissionId: input.submissionId,
            worksheetQuestionId: worksheetQuestion.id,
            questionNumber: item.questionNumber,
            performanceRatio,
            extractionConfidence,
            awardedMarks,
            maxMarks,
          }),
          structured: {
            evidence: conceptIds.map((conceptId) => ({
              userId: input.studentId,
              conceptId,
              evidenceType: 'homework_graded',
              signal: signal as 'supports_mastery' | 'supports_weakness' | 'neutral',
              summary,
              sourceEntityType: 'attempt',
              sourceEntityId: attempt.id,
              metadata: observationPayload,
            })),
            embedding: embeddings[0]
              ? {
                  content: embeddings[0].content,
                  chunkType: embeddings[0].chunkType,
                  conceptId: conceptIds[0] ?? null,
                }
              : undefined,
          },
        });

        for (const extra of embeddings.slice(1)) {
          await this.orchestrator.captureStudentLearningEvent({
            userId: input.studentId,
            source: 'homework',
            eventType: 'homework.embedding',
            entityType: 'attempt',
            entityId: attempt.id,
            conceptId: conceptIds[0] ?? null,
            rawPayload: versionedPayload('learningEventPayload', { chunkType: extra.chunkType }),
            structured: {
              embedding: { content: extra.content, chunkType: extra.chunkType, conceptId: conceptIds[0] ?? null },
            },
            idempotencyKey: `homework-embed:${attempt.id}:${extra.chunkType}:${extra.content.slice(0, 32)}`,
          });
        }

        void event;

        this.events.emit('attempt.completed', {
          id: attempt.id,
          userId: input.studentId,
          problemId,
          isCorrect,
          durationSec: 0,
          isRetry: false,
          tenantId: user?.tenantId ?? null,
          errorCodes,
          performanceRatio,
          context: SessionContext.HOMEWORK,
        });
      }

      await this.linkAnswerCopiesToQuestions(input.submissionId, input.items, input.answerCopies ?? []);
    } catch (err) {
      this.logger.error(`Homework capture failed for ${input.submissionId}: ${(err as Error).message}`);
    }
  }

  private async resolveConceptIds(
    input: {
      studentId: string;
      classLevel?: number | null;
      chapterLabel?: string | null;
    },
    worksheetQuestion: { id: string; prompt: string; answer: string | null; metadata?: unknown },
    item: GradedQuestionItem,
  ): Promise<string[]> {
    const meta = (worksheetQuestion.metadata ?? {}) as {
      conceptIds?: string[];
      conceptCodes?: string[];
    };
    if (meta.conceptIds?.length) return meta.conceptIds;

    const resolution = await this.conceptResolver.resolve({
      userId: input.studentId,
      classLevel: input.classLevel ?? null,
      chapter: input.chapterLabel ?? null,
      question: worksheetQuestion.prompt,
      answer: worksheetQuestion.answer,
      stepwiseMarking: item.marking,
    });
    return resolution.concepts.map((c) => c.id);
  }

  private async materializeHomeworkProblem(input: {
    userId: string;
    classLevel: number | null;
    worksheetQuestionId: string;
    prompt: string;
    answer: string | null;
    marks: number | null;
    conceptIds: string[];
  }): Promise<string> {
    const source = `homework:worksheetQuestion:${input.worksheetQuestionId}`;
    const existing = await this.prisma.problem.findFirst({
      where: { source },
      select: { id: true },
    });
    if (existing) return existing.id;

    const level = input.marks && input.marks >= 4 ? 4 : 3;
    let unitId: string | null = null;
    if (input.conceptIds.length) {
      const concept = await this.prisma.concept.findUnique({
        where: { id: input.conceptIds[0] },
        select: { unitId: true },
      });
      unitId = concept?.unitId ?? null;
    }
    if (!unitId) {
      const fallback = await this.prisma.unit.upsert({
        where: { name: 'Homework Questions' },
        update: {},
        create: {
          name: 'Homework Questions',
          order: 997,
          gradeLevels: input.classLevel ? [`CLASS_${input.classLevel}` as GradeLevel] : [],
        },
        select: { id: true },
      });
      unitId = fallback.id;
    }

    const problem = await this.prisma.problem.create({
      data: {
        source,
        unitId,
        difficulty: difficultyFromLevel(level),
        body: input.prompt,
        answer: input.answer ?? '',
        difficultyLevel: level,
        expectedTimeSec: 120,
        concepts: input.conceptIds.length
          ? { create: input.conceptIds.map((conceptId) => ({ conceptId, weight: 1 })) }
          : undefined,
      },
      select: { id: true },
    });
    return problem.id;
  }

  private async linkAnswerCopiesToQuestions(
    submissionId: string,
    items: GradedQuestionItem[],
    answerCopies: Array<{ id: string; metadata?: unknown }>,
  ) {
    if (!answerCopies.length) return;
    const questionNumbers = items.map((i) => i.questionNumber);
    for (const copy of answerCopies) {
      const existing = (copy.metadata ?? {}) as Record<string, unknown>;
      await this.prisma.studentAnswerCopy.update({
        where: { id: copy.id },
        data: {
          metadata: wrapAnswerCopyMetadata({
            ...existing,
            submissionId,
            linkedQuestionNumbers: questionNumbers,
          }) as Prisma.InputJsonValue,
        },
      });
    }
  }
}
