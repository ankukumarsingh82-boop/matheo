import { Difficulty, GradeLevel } from '@prisma/client';

export type AssessmentQuestionPayload = {
  questionId: string;
  source?: string;
  classLevel?: number;
  chapterCode?: string | null;
  topicCode?: string | null;
  conceptCodes?: string[];
  difficultyLevel?: number;
  difficultyTag?: string | null;
  estimatedTimeSec?: number;
  questionType: string;
  body: string;
  options?: string[] | null;
  answer?: string | null;
  hints?: string[];
  solution?: Record<string, unknown> | null;
};

export type AssessmentGeneratorResponse = {
  assessmentType: string;
  title: string;
  classLevel?: number | null;
  chapterCode?: string | null;
  durationMinutes: number;
  questionCount: number;
  adaptiveBasis?: Record<string, unknown>;
  revisionFocus?: string[];
  questions: AssessmentQuestionPayload[];
};

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export function difficultyFromLevel(level: number): Difficulty {
  if (level <= 2) return Difficulty.MIDDLE;
  if (level === 3) return Difficulty.UPPER_MIDDLE;
  if (level === 4) return Difficulty.SEMI_KILLER;
  return Difficulty.KILLER;
}

/** Resolve correct option index (0-based) from snapshot answer + options. */
export function resolveCorrectOptionIndex(
  answer: string | null | undefined,
  options: string[] | null | undefined,
): number {
  if (!answer || !options?.length) return 0;
  const trimmed = answer.trim();
  const letterMatch = /^([A-F])$/i.exec(trimmed);
  if (letterMatch) {
    const idx = LETTERS.indexOf(letterMatch[1].toUpperCase());
    if (idx >= 0 && idx < options.length) return idx;
  }
  const numeric = Number.parseInt(trimmed, 10);
  if (!Number.isNaN(numeric) && numeric >= 1 && numeric <= options.length) {
    return numeric - 1;
  }
  const byText = options.findIndex(
    (opt) => opt.trim().toLowerCase() === trimmed.toLowerCase(),
  );
  return byText >= 0 ? byText : 0;
}

export function optionLetter(index: number): string {
  return LETTERS[index] ?? String(index + 1);
}

export function sanitizeQuestionForClient(q: {
  id: string;
  questionIndex: number;
  sourceQuestionId: string;
  questionType: string;
  body: string;
  options: unknown;
  difficultyLevel: number;
  conceptCodes: string[];
  estimatedTimeSec: number;
  problemId?: string | null;
}) {
  const options = Array.isArray(q.options) ? (q.options as string[]) : null;
  return {
    id: q.id,
    questionIndex: q.questionIndex,
    questionId: q.sourceQuestionId,
    questionType: q.questionType,
    body: q.body,
    options,
    difficultyLevel: q.difficultyLevel,
    conceptCodes: q.conceptCodes,
    estimatedTimeSec: q.estimatedTimeSec,
    problemId: q.problemId ?? null,
  };
}

export function isoWeekAndStart(date = new Date()): { isoWeek: string; weekStart: Date } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 1 - day);
  const weekStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const thursday = new Date(d);
  thursday.setUTCDate(d.getUTCDate() + 3);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const isoWeek = `${thursday.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  return { isoWeek, weekStart };
}
