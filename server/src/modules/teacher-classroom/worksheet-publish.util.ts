import type { WorksheetDraft, WorksheetQuestion } from '@prisma/client';
import { resolveQuestionMarks } from './worksheet-marks.util';

export function isQuickGenerateWorksheet(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== 'object') return false;
  return (metadata as Record<string, unknown>).mode === 'quick';
}

function questionTypeFromMetadata(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const row = metadata as Record<string, unknown>;
  return typeof row.questionType === 'string' ? row.questionType : null;
}

export function suggestedMarksForPublish(
  worksheet: Pick<WorksheetDraft, 'metadata'>,
  question: WorksheetQuestion,
): number {
  const preserveExisting = isQuickGenerateWorksheet(worksheet.metadata);
  return resolveQuestionMarks({
    kind: question.kind,
    marks: question.marks,
    questionType: questionTypeFromMetadata(question.metadata),
    preserveExisting,
  });
}
