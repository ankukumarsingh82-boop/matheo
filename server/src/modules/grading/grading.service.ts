import { Injectable } from '@nestjs/common';
import { ErrorCode, ErrorType } from '@prisma/client';
import { calcGrade, calcPercentile } from '../../common/utils/grade-calculator.util';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export interface AttemptGradingSignals {
  isCorrect: boolean;
  distractorType?: string | null;
  durationSec: number;
  expectedTimeSec?: number | null;
  hintUsed: boolean;
  hintCount?: number;
  confidence?: number | null;
  stepByStepInput?: unknown;
  problemHasSteps: boolean;
}

export interface AttemptGradingResult {
  errorCodes: ErrorCode[];
  legacyErrorType: ErrorType;
}

@Injectable()
export class GradingService {
  constructor(private readonly prisma: PrismaService) {}

  gradeAttempt(signals: AttemptGradingSignals): AttemptGradingResult {
    if (signals.isCorrect) {
      return { errorCodes: [], legacyErrorType: ErrorType.OTHER };
    }

    const codes = new Set<ErrorCode>();

    switch (signals.distractorType) {
      case 'CONCEPT_CONFUSION':
        codes.add(ErrorCode.CON);
        break;
      case 'CALC_ERROR':
        codes.add(ErrorCode.CALC);
        break;
      case 'PROCESS_SKIP':
        codes.add(ErrorCode.LOGIC);
        break;
    }

    if (signals.problemHasSteps) {
      const steps = Array.isArray(signals.stepByStepInput) ? signals.stepByStepInput : [];
      if (steps.length === 0) codes.add(ErrorCode.LOGIC);
    }

    if (signals.hintUsed) codes.add(ErrorCode.CON);

    if (typeof signals.confidence === 'number' && signals.confidence >= 70) {
      codes.add(ErrorCode.CON);
    }

    if (
      signals.expectedTimeSec &&
      signals.durationSec > signals.expectedTimeSec * 1.5 &&
      codes.size === 0
    ) {
      codes.add(ErrorCode.LOGIC);
    }

    const errorCodes = Array.from(codes);

    let legacyErrorType: ErrorType = ErrorType.OTHER;
    if (codes.has(ErrorCode.CON)) legacyErrorType = ErrorType.CONCEPT_MISUNDERSTANDING;
    else if (codes.has(ErrorCode.CALC)) legacyErrorType = ErrorType.CALCULATION_MISTAKE;
    else if (codes.has(ErrorCode.LOGIC)) legacyErrorType = ErrorType.CONCEPT_MISUNDERSTANDING;
    else if (
      (signals.expectedTimeSec && signals.durationSec > signals.expectedTimeSec * 1.5) ||
      signals.durationSec > 240
    )
      legacyErrorType = ErrorType.TIME_SHORTAGE;
    else legacyErrorType = ErrorType.CALCULATION_MISTAKE;

    return { errorCodes, legacyErrorType };
  }

  async gradeMockExamResult(resultId: string, dto?: { totalScore?: number | null }) {
    const attempts = await this.prisma.attempt.findMany({
      where: { mockExamResultId: resultId },
      select: { isCorrect: true, durationSec: true },
    });

    let score = 0;
    let durationMin = 0;

    if (attempts.length > 0) {
      const correct = attempts.filter((attempt) => attempt.isCorrect).length;
      score = Math.round((correct / attempts.length) * 100);
      durationMin = Math.round(
        attempts.reduce((sum, attempt) => sum + attempt.durationSec, 0) / 60,
      );
    } else if (typeof dto?.totalScore === 'number') {
      score = dto.totalScore;
    }

    return {
      score,
      grade: calcGrade(score),
      percentile: calcPercentile(score),
      durationMin,
    };
  }
}
