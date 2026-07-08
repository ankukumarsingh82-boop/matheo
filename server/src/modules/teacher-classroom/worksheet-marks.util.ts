import { WorksheetQuestionKind } from '@prisma/client';

export function defaultMarksForQuestionKind(kind: WorksheetQuestionKind): number {
  return kind === WorksheetQuestionKind.MCQ ? 1 : 5;
}

export function defaultMarksForQuestionType(questionType?: string | null): number {
  const normalized = (questionType ?? '').toLowerCase();
  if (normalized === 'mcq') return 1;
  return 5;
}

export function resolveQuestionMarks(input: {
  kind: WorksheetQuestionKind;
  marks?: number | null;
  questionType?: string | null;
  preserveExisting?: boolean;
}): number {
  if (input.preserveExisting && typeof input.marks === 'number' && input.marks > 0) {
    return input.marks;
  }
  if (typeof input.marks === 'number' && input.marks > 0) {
    return input.marks;
  }
  if (input.questionType) {
    return defaultMarksForQuestionType(input.questionType);
  }
  return defaultMarksForQuestionKind(input.kind);
}
