import { WorksheetQuestionKind } from '@prisma/client';
import { kbFiguresToWorksheetMeta } from '../../kb/kb-figures';
import type { KbQuestionRow } from '../../kb/kb.types';
import { kbQuestionLatexFailed } from '../latex-render-gate';
import { classifyKbRowToSectionType } from '../quick-worksheet/candidate-ranker';
import type { QuickSectionQuestionType } from '../quick-worksheet/types';

export const CUSTOM_SELECT_SECTION_ORDER: QuickSectionQuestionType[] = [
  'mcq',
  'very_short',
  'short',
  'long',
  'case_study',
];

export const CUSTOM_SELECT_MARKS_DEFAULTS: Record<QuickSectionQuestionType, number> = {
  mcq: 1,
  very_short: 2,
  short: 3,
  long: 5,
  case_study: 5,
};

const SECTION_TYPE_LABELS: Record<QuickSectionQuestionType, string> = {
  mcq: 'Multiple Choice',
  very_short: 'Very Short Answer',
  short: 'Short Answer',
  long: 'Long Answer',
  case_study: 'Case Study',
};

export type CustomSelectSectionCounts = Record<QuickSectionQuestionType, number>;

export function emptyCustomSelectSectionCounts(): CustomSelectSectionCounts {
  return { mcq: 0, very_short: 0, short: 0, long: 0, case_study: 0 };
}

export function resolveCustomSelectMarks(
  marksByType?: Partial<Record<QuickSectionQuestionType, number>>,
): Record<QuickSectionQuestionType, number> {
  const next = { ...CUSTOM_SELECT_MARKS_DEFAULTS };
  for (const type of CUSTOM_SELECT_SECTION_ORDER) {
    const value = marksByType?.[type];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      next[type] = value;
    }
  }
  return next;
}

export function mapCustomSelectQuestionKind(value: QuickSectionQuestionType): WorksheetQuestionKind {
  switch (value) {
    case 'mcq':
      return WorksheetQuestionKind.MCQ;
    case 'very_short':
    case 'short':
      return WorksheetQuestionKind.SHORT_ANSWER;
    case 'long':
      return WorksheetQuestionKind.LONG_ANSWER;
    default:
      return WorksheetQuestionKind.FREE_RESPONSE;
  }
}

export type CustomSelectPlannedQuestion = {
  kbQuestionId: string;
  position: number;
  sectionId: string;
  sectionLabel: string;
  questionType: QuickSectionQuestionType;
  marks: number;
  prompt: string;
  answer: string | null;
  options: unknown;
  subQuestions: unknown;
  casePassage: string | null;
  primaryConcept: string | null;
  bloomLevel: string | null;
  difficulty: string | null;
  chapterNumber: number;
  metadata: Record<string, unknown>;
};

export type CustomSelectPlannedSection = {
  id: string;
  label: string;
  questionType: QuickSectionQuestionType;
  marksPerQuestion: number;
  sectionPoints: number;
  questions: CustomSelectPlannedQuestion[];
};

export type CustomSelectPlannedWorksheet = {
  title: string;
  summary: { sectionCount: number; itemCount: number; totalPoints: number };
  sections: CustomSelectPlannedSection[];
};

export function buildCustomSelectWorksheet(args: {
  rowsById: Map<string, KbQuestionRow>;
  orderedIds: string[];
  marksByType: Record<QuickSectionQuestionType, number>;
  title: string;
}): CustomSelectPlannedWorksheet {
  const buckets = new Map<QuickSectionQuestionType, CustomSelectPlannedQuestion[]>();
  for (const type of CUSTOM_SELECT_SECTION_ORDER) buckets.set(type, []);

  for (const id of args.orderedIds) {
    const row = args.rowsById.get(id);
    if (!row) continue;
    const questionType = classifyKbRowToSectionType(row);
    if (!questionType) continue;
    if (kbQuestionLatexFailed(row)) continue;
    const figures = kbFiguresToWorksheetMeta(row);
    buckets.get(questionType)!.push({
      kbQuestionId: row.id,
      position: 0,
      sectionId: '',
      sectionLabel: '',
      questionType,
      marks: args.marksByType[questionType],
      prompt: row.body,
      answer: row.answer,
      options: row.options,
      subQuestions: row.subQuestions,
      casePassage: row.casePassage ?? null,
      primaryConcept: row.primaryConcept,
      bloomLevel: row.bloomLevel,
      difficulty: row.difficulty,
      chapterNumber: row.chapterNumber,
      metadata: {
        documentId: row.documentId,
        reasoningGraph: row.reasoningGraph,
        ...figures,
      },
    });
  }

  const presentTypes = CUSTOM_SELECT_SECTION_ORDER.filter((type) => (buckets.get(type)?.length ?? 0) > 0);
  const sections: CustomSelectPlannedSection[] = presentTypes.map((questionType, index) => {
    const letter = String.fromCharCode(65 + index);
    const label = `Section ${letter}: ${SECTION_TYPE_LABELS[questionType]}`;
    const id = `section-${questionType}`;
    const marksPerQuestion = args.marksByType[questionType];
    const questions = (buckets.get(questionType) ?? []).map((question) => ({
      ...question,
      sectionId: id,
      sectionLabel: label,
      marks: marksPerQuestion,
    }));
    return {
      id,
      label,
      questionType,
      marksPerQuestion,
      sectionPoints: questions.length * marksPerQuestion,
      questions,
    };
  });

  let position = 0;
  const positioned = sections.map((section) => ({
    ...section,
    questions: section.questions.map((question) => {
      const next = { ...question, position };
      position += 1;
      return next;
    }),
  }));

  const itemCount = positioned.reduce((sum, section) => sum + section.questions.length, 0);
  const totalPoints = positioned.reduce((sum, section) => sum + section.sectionPoints, 0);

  return {
    title: args.title,
    summary: {
      sectionCount: positioned.length,
      itemCount,
      totalPoints,
    },
    sections: positioned,
  };
}
