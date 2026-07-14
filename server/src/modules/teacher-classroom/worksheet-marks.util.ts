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
  /** When true (quick-generate), keep section/slot marks. Upload/build always use defaults. */
  preserveExisting?: boolean;
}): number {
  if (input.preserveExisting && typeof input.marks === 'number' && input.marks > 0) {
    return input.marks;
  }
  if (input.questionType) {
    return defaultMarksForQuestionType(input.questionType);
  }
  return defaultMarksForQuestionKind(input.kind);
}
