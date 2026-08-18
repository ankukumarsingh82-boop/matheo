export const HOMEWORK_WORKSHEET_SOURCE_PREFIX = 'homework:worksheetQuestion:';

export function homeworkQuestionIdFromSource(source: string | null | undefined): string | null {
  if (!source?.startsWith(HOMEWORK_WORKSHEET_SOURCE_PREFIX)) return null;
  const id = source.slice(HOMEWORK_WORKSHEET_SOURCE_PREFIX.length).trim();
  return id || null;
}

export function formatHomeworkNoteTitle(input: {
  assignmentTitle?: string | null;
  draftTitle?: string | null;
  questionNumber?: string | null;
}): string {
  const qn = input.questionNumber?.trim();
  const qLabel = !qn ? null : /^q/i.test(qn) ? qn : `Q${qn}`;
  const title = input.assignmentTitle?.trim() || input.draftTitle?.trim() || null;
  if (title && qLabel) return `${title} · ${qLabel}`;
  if (title) return title;
  if (qLabel) return `Homework · ${qLabel}`;
  return 'Homework question';
}
