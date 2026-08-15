import { WorksheetQuestionKind } from '@prisma/client';

export function defaultMarksForQuestionKind(_kind: WorksheetQuestionKind): number {
  return 5;
}

export function defaultMarksForQuestionType(_questionType?: string | null): number {
  return 5;
}

export function resolveQuestionMarks(input: {
  kind: WorksheetQuestionKind;
  marks?: number | null;
  questionType?: string | null;
  /** @deprecated Prefer stored marks whenever present; kept for call-site compatibility. */
  preserveExisting?: boolean;
}): number {
  if (typeof input.marks === 'number' && Number.isFinite(input.marks) && input.marks >= 0) {
    return input.marks;
  }
  if (input.questionType) {
    return defaultMarksForQuestionType(input.questionType);
  }
  return defaultMarksForQuestionKind(input.kind);
}
