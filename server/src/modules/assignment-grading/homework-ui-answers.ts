import { parseWorksheetQuestionOptions } from '../teacher-classroom/worksheet-question-options';
import { questionNumberForWorksheetQuestion } from './grading-setup.mapper';

export const HOMEWORK_UI_ANSWERS_SCHEMA = 'homework-ui-answers@1' as const;

export type HomeworkUiMcqAnswer = {
  position: number;
  selectedKey: string;
  questionNumber?: string;
};

export type HomeworkStructuredAnswers = {
  schemaVersion: typeof HOMEWORK_UI_ANSWERS_SCHEMA;
  mcq: HomeworkUiMcqAnswer[];
};

export type WorksheetQuestionForMcqValidation = {
  position: number;
  prompt: string;
  kind?: string | null;
  options?: unknown;
  sourceLabel?: string | null;
  questionRef?: string | null;
  metadata?: unknown;
};

const SELECTED_KEY_RE = /^[A-D]$/i;

function normalizeSelectedKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!SELECTED_KEY_RE.test(trimmed)) return null;
  return trimmed.toUpperCase();
}

function parseMcqAnswersRaw(raw: unknown): Array<{ position: number; selectedKey: string }> {
  let value = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      value = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];

  const out: Array<{ position: number; selectedKey: string }> = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const position = typeof row.position === 'number' ? row.position : Number(row.position);
    const selectedKey = normalizeSelectedKey(row.selectedKey);
    if (!Number.isInteger(position) || position < 0 || !selectedKey) continue;
    out.push({ position, selectedKey });
  }
  return out;
}

/** Validate client mcqAnswers against worksheet MCQ questions; returns null when empty. */
export function buildHomeworkStructuredAnswers(
  rawMcqAnswers: unknown,
  worksheetQuestions: WorksheetQuestionForMcqValidation[],
): HomeworkStructuredAnswers | null {
  const parsed = parseMcqAnswersRaw(rawMcqAnswers);
  if (!parsed.length) return null;

  const byPosition = new Map(worksheetQuestions.map((q) => [q.position, q]));
  const mcq: HomeworkUiMcqAnswer[] = [];
  const seen = new Set<number>();

  for (const answer of parsed) {
    if (seen.has(answer.position)) continue;
    const question = byPosition.get(answer.position);
    if (!question) continue;

    const options = parseWorksheetQuestionOptions(
      question.options,
      question.prompt,
      null,
      question.kind,
    );
    if (!options?.length) continue;

    const allowed = new Set(options.map((option) => option.key.trim().toUpperCase()));
    if (!allowed.has(answer.selectedKey)) continue;

    seen.add(answer.position);
    mcq.push({
      position: answer.position,
      selectedKey: answer.selectedKey,
      questionNumber: questionNumberForWorksheetQuestion({
        position: question.position,
        questionRef: question.questionRef ?? null,
        metadata: question.metadata ?? null,
      } as Parameters<typeof questionNumberForWorksheetQuestion>[0]),
    });
  }

  if (!mcq.length) return null;
  return { schemaVersion: HOMEWORK_UI_ANSWERS_SCHEMA, mcq };
}

export function parseHomeworkStructuredAnswers(raw: unknown): HomeworkStructuredAnswers | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (row.schemaVersion !== HOMEWORK_UI_ANSWERS_SCHEMA) return null;
  if (!Array.isArray(row.mcq)) return null;

  const mcq: HomeworkUiMcqAnswer[] = [];
  for (const entry of row.mcq) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const position = typeof item.position === 'number' ? item.position : Number(item.position);
    const selectedKey = normalizeSelectedKey(item.selectedKey);
    if (!Number.isInteger(position) || position < 0 || !selectedKey) continue;
    const questionNumber =
      typeof item.questionNumber === 'string' && item.questionNumber.trim()
        ? item.questionNumber.trim()
        : undefined;
    mcq.push({ position, selectedKey, questionNumber });
  }
  return mcq.length ? { schemaVersion: HOMEWORK_UI_ANSWERS_SCHEMA, mcq } : null;
}

type ExtractItemLike = {
  questionNumber?: string;
  studentAnswer?: string | null;
  studentWork?: string | null;
  [key: string]: unknown;
};

/**
 * Prefer UI MCQ selections over OCR extract for matching question numbers.
 * Annotates studentWork with UI_SELECTED provenance; leaves OCR work text otherwise.
 */
export function applyUiMcqOverridesToExtractItems<T extends ExtractItemLike>(
  items: T[],
  uiMcqAnswers: HomeworkUiMcqAnswer[] | null | undefined,
): T[] {
  if (!uiMcqAnswers?.length) return items;

  const byQuestionNumber = new Map<string, string>();
  for (const answer of uiMcqAnswers) {
    const qn = answer.questionNumber?.trim();
    if (!qn) continue;
    byQuestionNumber.set(qn, answer.selectedKey);
  }
  if (!byQuestionNumber.size) return items;

  return items.map((item) => {
    const qn = typeof item.questionNumber === 'string' ? item.questionNumber.trim() : '';
    const selectedKey = qn ? byQuestionNumber.get(qn) : undefined;
    if (!selectedKey) return item;

    const work = typeof item.studentWork === 'string' ? item.studentWork : '';
    const provenance = `UI_SELECTED: ${selectedKey}`;
    const studentWork = work.includes(provenance)
      ? work
      : work.trim()
        ? `${provenance}\n${work}`
        : provenance;

    return {
      ...item,
      studentAnswer: selectedKey,
      studentWork,
    };
  });
}
