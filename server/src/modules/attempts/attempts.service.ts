import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ErrorCode } from '@prisma/client';
import { AttemptsRepository } from './attempts.repository';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { LearningEventsService } from '../learning-events/learning-events.service';

/**
 * 명세서 §4 Flow 2 — POST /attempts 응답:
 *   { attemptId, isCorrect, basicFeedback, nextAction }
 *
 *   basicFeedback / nextAction 은 rule-based errorCodes 로 즉시 생성.
 *   LLM 분석 결과는 비동기로 reasoningSummary 가 채워짐 (Attempt detail 에서 노출).
 */
@Injectable()
export class AttemptsService {
  constructor(
    private readonly repo: AttemptsRepository,
    private readonly events: EventEmitter2,
    private readonly prisma: PrismaService,
    private readonly learningEvents: LearningEventsService,
  ) {}

  async create(userId: string, dto: any) {
    const attempt = await this.repo.create(userId, dto);
    this.events.emit('attempt.completed', attempt);

    void this.learningEvents
      .emit({
        userId,
        eventType: 'attempt.completed',
        entityType: 'attempt',
        entityId: attempt.id,
        tenantId: attempt.tenantId ?? null,
        payload: {
          problemId: attempt.problemId,
          isCorrect: attempt.isCorrect,
          durationSec: attempt.durationSec,
          hintUsed: attempt.hintUsed,
          confidence: attempt.confidence,
          errorCodes: attempt.errorCodes,
          isRetry: attempt.isRetry,
          conceptTags: attempt.conceptTags,
          assessmentSessionId: attempt.assessmentSessionId ?? null,
        },
      })
      .catch(() => undefined);

    // 선택된 보기 + 정답 보기 정보 추가 (해설/rationale 노출용).
    let selectedChoice: any = null;
    let correctChoice: any = null;
    if (attempt.choiceId) {
      selectedChoice = await this.prisma.problemChoice.findUnique({
        where: { id: attempt.choiceId },
        select: {
          id: true,
          choiceIndex: true,
          text: true,
          isCorrect: true,
          distractorType: true,
          rationale: true,
          stepId: true,
        },
      });
      if (selectedChoice && !selectedChoice.isCorrect) {
        correctChoice = await this.prisma.problemChoice.findFirst({
          where: { stepId: selectedChoice.stepId, isCorrect: true },
          select: { id: true, choiceIndex: true, text: true },
        });
      }
    }

    // 명세서 §4 Flow 2 반환 스키마 + raw row 함께 제공 (호환).
    return {
      ...attempt,
      attemptId: attempt.id,
      basicFeedback: this.buildBasicFeedback(attempt),
      nextAction: this.buildNextAction(attempt),
      selectedChoice,
      correctChoice,
    };
  }

  private buildBasicFeedback(a: {
    isCorrect: boolean;
    errorCodes: ErrorCode[];
    hintUsed: boolean;
    durationSec: number;
  }): string {
    if (a.isCorrect) {
      if (a.hintUsed) return 'Correct! Next time, try once more without hints.';
      return 'Correct!';
    }
    if (a.errorCodes.includes(ErrorCode.SIGN)) return 'Check the sign in your working — a sign error is likely.';
    if (a.errorCodes.includes(ErrorCode.CALC)) return 'A calculation step looks off — review your arithmetic.';
    if (a.errorCodes.includes(ErrorCode.CON)) return 'The concept may not have been applied correctly.';
    if (a.errorCodes.includes(ErrorCode.FORMULA)) return 'Review the formula you chose and how you applied it.';
    if (a.errorCodes.includes(ErrorCode.LOGIC)) return 'A step in your solution may be missing or out of order.';
    if (a.errorCodes.includes(ErrorCode.GRAPH)) return 'Review how you read or used the graph.';
    if (a.errorCodes.includes(ErrorCode.UNIT)) return 'Check your unit conversion.';
    if (a.errorCodes.includes(ErrorCode.ALG)) return 'Review your algebraic manipulation.';
    if (a.errorCodes.includes(ErrorCode.TIME))
      return 'Time pressure may have affected this attempt — we can work on pacing next.';
    if (a.errorCodes.includes(ErrorCode.OTHER))
      return 'Not quite right — let\'s narrow down where the working went wrong.';
    if (a.durationSec > 240)
      return 'That took a while — try outlining the steps before you solve next time.';
    return 'Let\'s try this one again together.';
  }

  private buildNextAction(a: { isCorrect: boolean; errorCodes: ErrorCode[] }): string {
    if (a.isCorrect) return 'We\'ll suggest a slightly harder problem on the same concept.';
    if (a.errorCodes.includes(ErrorCode.TIME))
      return 'We\'ll suggest a similar problem to practise time management.';
    if (a.errorCodes.length === 0) return 'We\'ll suggest another problem at a similar level.';
    return 'We\'ll suggest a same-concept problem to check each step.';
  }
}
