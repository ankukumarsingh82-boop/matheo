import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import {
  errorTypeFromErrorCodes,
  normalizeErrorCodes,
} from '../../common/utils/error-classification.util';
import { normalizeConfidencePair } from '../../common/utils/confidence-scale.util';
import { GradingService } from '../grading/grading.service';
import { ErrorType } from '@prisma/client';
import { ATTEMPT_OBSERVATION_SCHEMA } from '../memory/memory-capture.util';

/**
 * AttemptsRepository — Attempt 1 row 저장 + WrongNote upsert + 이벤트 페이로드 구성.
 *
 *   요구사항 명세서 Flow 2 (문제 제출):
 *     1) 채점 (객관식 choiceId 또는 단일답안 answer)
 *     2) GradingService 로 errorCodes 1차 추정
 *     3) Attempt row create — 신규 필드 (stepByStepInput, hintCount,
 *        selfConfidenceScore, errorCodes, tenantId) 포함
 *     4) 오답이면 WrongNote upsert (호환 유지)
 *     5) 이벤트 페이로드에 모든 시그널 포함 → mastery / errorPattern listener 가 사용
 *
 *   LLM 비동기 분석은 별도 worker (LLMAnalysisService — Phase 2 후속) 가
 *   attempt.completed 이벤트를 받아 처리.
 */
@Injectable()
export class AttemptsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly grading: GradingService,
  ) {}

  async create(userId: string, dto: any) {
    const problem = await this.prisma.problem.findUniqueOrThrow({
      where: { id: dto.problemId },
      include: { concepts: { select: { conceptId: true } } },
    });

    // 두 모드 지원:
    //   (A) 객관식: choiceId 제공 → ProblemChoice.isCorrect 기준
    //   (B) 단일답안: answer 문자열 → problem.answer 와 비교
    let isCorrect: boolean;
    let answerText: string;
    let distractorType: string | null = null;

    if (dto.choiceId) {
      const choice = await this.prisma.problemChoice.findUnique({
        where: { id: dto.choiceId },
        select: { id: true, text: true, isCorrect: true, distractorType: true, stepId: true },
      });
      if (!choice) throw new Error(`Invalid choiceId: ${dto.choiceId}`);
      isCorrect =
        typeof dto.isCorrectOverride === 'boolean' ? dto.isCorrectOverride : choice.isCorrect;
      answerText = choice.text;
      distractorType = choice.distractorType ?? null;
    } else {
      isCorrect =
        typeof dto.isCorrectOverride === 'boolean'
          ? dto.isCorrectOverride
          : problem.answer.trim() === String(dto.answer ?? '').trim();
      answerText = String(dto.answer ?? '');
    }

    // Retry: study session step retries, or assessment question retries (attemptNo > 1).
    const studyRetry = !!(
      dto.studySessionId &&
      typeof dto.stepIndex === 'number' &&
      (await this.prisma.attempt.count({
        where: {
          userId,
          problemId: dto.problemId,
          studySessionId: dto.studySessionId,
          stepIndex: dto.stepIndex,
        },
      })) > 0
    );
    const assessmentRetry =
      dto.assessmentIsRetry === true ||
      (dto.assessmentSessionId &&
        typeof dto.questionIndex === 'number' &&
        ((typeof dto.attemptNo === 'number' && dto.attemptNo > 1) ||
          (await this.prisma.attempt.count({
            where: {
              userId,
              problemId: dto.problemId,
              assessmentSessionId: dto.assessmentSessionId,
              questionIndex: dto.questionIndex,
            },
          })) > 0));
    const isRetry = studyRetry || assessmentRetry;

    const timeOfDay =
      typeof dto.timeOfDay === 'number'
        ? Math.max(0, Math.min(23, Math.floor(dto.timeOfDay)))
        : new Date().getHours();
    const deviceType =
      typeof dto.deviceType === 'string' && ['android', 'ios', 'web'].includes(dto.deviceType)
        ? dto.deviceType
        : null;
    const normalizedConfidence = normalizeConfidencePair({
      confidence: typeof dto.confidence === 'number' ? dto.confidence : null,
      selfConfidenceScore:
        typeof dto.selfConfidenceScore === 'number' ? dto.selfConfidenceScore : null,
    });

    // GradingService 로 rule-based errorCodes + legacyErrorType 1차 추정.
    const stepByStepInput = Array.isArray(dto.stepByStepInput) ? dto.stepByStepInput : null;
    const graded =
      Array.isArray(dto.errorCodesOverride) && dto.errorCodesOverride.length > 0
        ? {
            errorCodes: dto.errorCodesOverride,
            legacyErrorType: errorTypeFromErrorCodes(dto.errorCodesOverride, ErrorType.OTHER),
          }
        : this.grading.gradeAttempt({
            isCorrect,
            distractorType,
            durationSec: dto.durationSec ?? 0,
            expectedTimeSec: problem.expectedTimeSec ?? null,
            hintUsed: dto.hintUsed === true,
            hintCount: dto.hintCount,
            confidence: normalizedConfidence.confidence,
            stepByStepInput,
            problemHasSteps: !!problem.expectedSolutionSteps,
          });
    const { errorCodes, legacyErrorType } = graded;
    const normalizedErrorCodes = normalizeErrorCodes(errorCodes, legacyErrorType);
    const normalizedErrorType = errorTypeFromErrorCodes(normalizedErrorCodes, legacyErrorType);

    // tenantId — User 로부터 lookup (denormalize).
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { tenantId: true },
    });
    const tenantId = user?.tenantId ?? null;

    const performanceRatio =
      typeof dto.performanceRatio === 'number'
        ? Math.max(0, Math.min(1, dto.performanceRatio))
        : isCorrect
          ? 1
          : 0;
    const extractionConfidence =
      typeof dto.extractionConfidence === 'number'
        ? Math.max(0, Math.min(1, dto.extractionConfidence))
        : null;
    const observationPayload =
      dto.observationPayload && typeof dto.observationPayload === 'object'
        ? dto.observationPayload
        : null;

    const attempt = await this.prisma.attempt.create({
      data: {
        userId,
        problemId: dto.problemId,
        tenantId,
        context: dto.context ?? 'STUDY',
        answer: answerText,
        isCorrect,
        durationSec: dto.durationSec ?? 0,
        responseTimeMs:
          typeof dto.responseTimeMs === 'number'
            ? Math.max(0, Math.floor(dto.responseTimeMs))
            : null,
        confidence: normalizedConfidence.confidence,
        selfConfidenceScore: normalizedConfidence.selfConfidenceScore,
        hintUsed: dto.hintUsed === true,
        hintCount: typeof dto.hintCount === 'number' ? Math.max(0, Math.floor(dto.hintCount)) : 0,
        stepByStepInput: stepByStepInput ?? undefined,
        errorCodes: normalizedErrorCodes,
        deviceType,
        timeOfDay,
        stepIndex: typeof dto.stepIndex === 'number' ? dto.stepIndex : null,
        choiceId: dto.choiceId ?? null,
        studySessionId: dto.studySessionId ?? null,
        mockExamResultId: dto.mockExamResultId ?? null,
        assessmentSessionId: dto.assessmentSessionId ?? null,
        assessmentQuestionId: dto.assessmentQuestionId ?? null,
        questionIndex: typeof dto.questionIndex === 'number' ? dto.questionIndex : null,
        attemptNo: typeof dto.attemptNo === 'number' ? Math.max(1, dto.attemptNo) : 1,
        answerChangedCount:
          typeof dto.answerChangedCount === 'number' ? Math.max(0, dto.answerChangedCount) : 0,
        skipped: dto.skipped === true,
        markedForReview: dto.markedForReview === true,
        performanceRatio,
        extractionConfidence,
        observationSchemaVersion: observationPayload ? ATTEMPT_OBSERVATION_SCHEMA : null,
        observationPayload: observationPayload ?? undefined,
        assignmentSubmissionId: dto.assignmentSubmissionId ?? null,
        worksheetQuestionId: dto.worksheetQuestionId ?? null,
      },
    });

    // 오답 + 첫 시도일 때만 WrongNote upsert (호환 유지).
    if (!isCorrect && !isRetry) {
      await this.prisma.wrongNote.upsert({
        where: { userId_problemId: { userId, problemId: dto.problemId } },
        update: {
          occurrences: { increment: 1 },
          errorType: normalizedErrorType,
          errorCodes: normalizedErrorCodes,
        },
        create: {
          userId,
          problemId: dto.problemId,
          errorType: normalizedErrorType,
          errorCodes: normalizedErrorCodes,
          insight: '',
          status: 'PENDING',
        },
      });
    }

    // 이벤트 페이로드 — mastery-trajectory.listener 가 이걸로 갱신 수행.
    //   명세서 §1-2: conceptTags / difficultyLevel 도 API 응답에 명시 노출 (Attempt 자체에는 정규화 안 됨, Problem 참조).
    const conceptIds = problem.concepts.map((c) => c.conceptId);
    const conceptCodes = await this.prisma.concept.findMany({
      where: { id: { in: conceptIds } },
      select: { code: true },
    });
    return Object.assign(attempt, {
      isRetry,
      errorTypeForSnapshot: normalizedErrorType,
      errorCodes: normalizedErrorCodes,
      tenantId,
      conceptIds,
      conceptTags: conceptCodes.map((c) => c.code), // 명세서 §1-2
      difficultyLevel: problem.difficultyLevel, // 명세서 §1-2
      performanceRatio,
      extractionConfidence,
      observationPayload,
      deviceType,
    });
  }
}
