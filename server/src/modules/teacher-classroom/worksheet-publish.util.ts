import type { WorksheetDraft, WorksheetQuestion } from '@prisma/client';
import { resolveQuestionMarks } from './worksheet-marks.util';

export function isKbSourcedWorksheet(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== 'object') return false;
  const mode = (metadata as Record<string, unknown>).mode;
  return mode === 'quick' || mode === 'custom-select';
}

export function isQuickGenerateWorksheet(metadata: unknown): boolean {
  return isKbSourcedWorksheet(metadata);
}

function questionTypeFromMetadata(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const row = metadata as Record<string, unknown>;
  return typeof row.questionType === 'string' ? row.questionType : null;
}

export function suggestedMarksForPublish(
  _worksheet: Pick<WorksheetDraft, 'metadata'>,
  question: WorksheetQuestion,
): number {
  return resolveQuestionMarks({
    kind: question.kind,
    marks: question.marks,
    questionType: questionTypeFromMetadata(question.metadata),
  });
}
