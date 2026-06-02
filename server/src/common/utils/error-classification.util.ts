import { ErrorCode, ErrorType } from '@prisma/client';

const fallbackErrorCodesByType: Record<ErrorType, ErrorCode[]> = {
  [ErrorType.CONCEPT_MISUNDERSTANDING]: [ErrorCode.CON],
  [ErrorType.CALCULATION_MISTAKE]: [ErrorCode.CALC],
  [ErrorType.TIME_SHORTAGE]: [ErrorCode.TIME],
  [ErrorType.OTHER]: [ErrorCode.OTHER],
};

const primaryErrorCodeOrder: ErrorCode[] = [
  ErrorCode.CON,
  ErrorCode.FORMULA,
  ErrorCode.LOGIC,
  ErrorCode.GRAPH,
  ErrorCode.CALC,
  ErrorCode.SIGN,
  ErrorCode.ALG,
  ErrorCode.UNIT,
  ErrorCode.TIME,
  ErrorCode.OTHER,
];

const conceptErrorCodes = new Set<ErrorCode>([
  ErrorCode.CON,
  ErrorCode.FORMULA,
  ErrorCode.LOGIC,
  ErrorCode.GRAPH,
]);

const calculationErrorCodes = new Set<ErrorCode>([
  ErrorCode.CALC,
  ErrorCode.SIGN,
  ErrorCode.ALG,
  ErrorCode.UNIT,
]);

export function normalizeErrorCodes(
  errorCodes: ErrorCode[] | null | undefined,
  fallbackType?: ErrorType | null,
): ErrorCode[] {
  const deduped = Array.from(new Set((errorCodes ?? []).filter(Boolean)));
  if (deduped.length > 0) {
    return deduped;
  }
  if (fallbackType) {
    return fallbackErrorCodesByType[fallbackType];
  }
  return [];
}

export function errorTypeFromErrorCodes(
  errorCodes: ErrorCode[] | null | undefined,
  fallback: ErrorType = ErrorType.OTHER,
): ErrorType {
  const normalized = normalizeErrorCodes(errorCodes);

  if (normalized.some((code) => conceptErrorCodes.has(code))) {
    return ErrorType.CONCEPT_MISUNDERSTANDING;
  }
  if (normalized.some((code) => calculationErrorCodes.has(code))) {
    return ErrorType.CALCULATION_MISTAKE;
  }
  if (normalized.includes(ErrorCode.TIME)) {
    return ErrorType.TIME_SHORTAGE;
  }
  if (normalized.includes(ErrorCode.OTHER)) {
    return ErrorType.OTHER;
  }

  return fallback;
}

export function primaryErrorCode(
  errorCodes: ErrorCode[] | null | undefined,
  fallbackType?: ErrorType | null,
): ErrorCode | null {
  const normalized = normalizeErrorCodes(errorCodes, fallbackType);
  for (const code of primaryErrorCodeOrder) {
    if (normalized.includes(code)) {
      return code;
    }
  }
  return null;
}
