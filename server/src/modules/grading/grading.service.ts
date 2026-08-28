import { Injectable } from '@nestjs/common';
import { ErrorCode, ErrorType } from '@prisma/client';
import { errorTypeFromErrorCodes } from '../../common/utils/error-classification.util';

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

    if (signals.expectedTimeSec && signals.durationSec > signals.expectedTimeSec * 1.5) {
      codes.add(ErrorCode.TIME);
    }

    if (codes.size === 0) {
      if (signals.durationSec > 240) codes.add(ErrorCode.TIME);
      else codes.add(ErrorCode.OTHER);
    }

    const errorCodes = Array.from(codes);
    const legacyErrorType = errorTypeFromErrorCodes(errorCodes, ErrorType.OTHER);

    return { errorCodes, legacyErrorType };
  }
}
