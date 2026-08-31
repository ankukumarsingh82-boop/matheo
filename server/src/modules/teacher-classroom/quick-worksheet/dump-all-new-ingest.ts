import { kbFiguresToWorksheetMeta } from '../../kb/kb-figures';
import { kbQuestionLatexFailed } from '../latex-render-gate';
import type { KbQuestionRow } from '../../kb/kb.types';
import type {
  QuickGeneratedSection,
  QuickGeneratedWorksheet,
  QuickSectionQuestionType,
  QuickWorksheetQuestion,
  QuickWorksheetRequest,
} from './types';

export const NO_SIMPLE_MODE_CHAPTER_MESSAGE =
  'No Worksheet Simple Mode book for this chapter';

export const LOCAL_DUMP_PRODUCTION_MESSAGE =
  'dumpAllNewIngest is only available in local development.';

export function assertLocalDumpAllowed(env = process.env.NODE_ENV) {
  if (env === 'production') {
    throw new Error(LOCAL_DUMP_PRODUCTION_MESSAGE);
  }
}

export function isLocalDumpAllowed(env = process.env.NODE_ENV): boolean {
  return env !== 'production';
}

const CASE_STUDY_TYPES = new Set(['case_study', 'case_based', 'source_based', 'passage']);

export type DumpTypeBucket = 'mcq' | 'short' | 'long' | 'case_study';

export type DumpTypeCounts = {
  available: boolean;
  mcq: number;
  short: number;
  long: number;
  caseStudy: number;
  total: number;
};

export function dumpBucketForKbType(questionType: string): DumpTypeBucket | null {
  const type = questionType.trim().toLowerCase();
  if (type === 'mcq') return 'mcq';
  if (type === 'short_answer') return 'short';
  if (type === 'long_answer') return 'long';
  if (CASE_STUDY_TYPES.has(type)) return 'case_study';
  return null;
}

export function emptyDumpTypeCounts(): DumpTypeCounts {
  return { available: false, mcq: 0, short: 0, long: 0, caseStudy: 0, total: 0 };
}

export function countDumpTypes(rows: KbQuestionRow[]): DumpTypeCounts {
  const counts = emptyDumpTypeCounts();
  for (const row of rows) {
    if (!rowUsableForDump(row)) continue;
    const bucket = dumpBucketForKbType(row.questionType);
    if (bucket === 'mcq') counts.mcq += 1;
    else if (bucket === 'short') counts.short += 1;
    else if (bucket === 'long') counts.long += 1;
    else if (bucket === 'case_study') counts.caseStudy += 1;
  }
  counts.total = counts.mcq + counts.short + counts.long + counts.caseStudy;
  counts.available = counts.total > 0;
  return counts;
}

function hasMcqOptions(options: unknown): boolean {
  if (options == null) return false;
  if (typeof options === 'string') {
    const trimmed = options.trim();
    return trimmed !== '' && trimmed !== 'null' && trimmed !== '[]' && trimmed !== '{}';
  }
  if (Array.isArray(options)) return options.length > 0;
  if (typeof options === 'object') return Object.keys(options as object).length > 0;
  return true;
}

export function rowUsableForDump(row: KbQuestionRow): boolean {
  const bucket = dumpBucketForKbType(row.questionType);
  if (!bucket) return false;
  if (bucket === 'mcq' && !hasMcqOptions(row.options)) return false;
  if (kbQuestionLatexFailed(row)) return false;
  return true;
}

const DUMP_SECTIONS: Array<{
  id: string;
  label: string;
  questionType: QuickSectionQuestionType;
  marksPerQuestion: number;
  bucket: DumpTypeBucket;
}> = [
  {
    id: 'section-a',
    label: 'Section A: Multiple Choice',
    questionType: 'mcq',
    marksPerQuestion: 1,
    bucket: 'mcq',
  },
  {
    id: 'section-c',
    label: 'Section C: Short Answer',
    questionType: 'short',
    marksPerQuestion: 2,
    bucket: 'short',
  },
  {
    id: 'section-d',
    label: 'Section D: Long Answer',
    questionType: 'long',
    marksPerQuestion: 5,
    bucket: 'long',
  },
  {
    id: 'section-e',
    label: 'Section E: Case Study',
    questionType: 'case_study',
    marksPerQuestion: 5,
    bucket: 'case_study',
  },
];

export function buildDumpAllWorksheet(
  rows: KbQuestionRow[],
  request: QuickWorksheetRequest,
): QuickGeneratedWorksheet {
  const usable = rows.filter(rowUsableForDump);
  const grouped = new Map<DumpTypeBucket, KbQuestionRow[]>();
  for (const row of usable) {
    const bucket = dumpBucketForKbType(row.questionType);
    if (!bucket) continue;
    const list = grouped.get(bucket) ?? [];
    list.push(row);
    grouped.set(bucket, list);
  }

  let position = 0;
  const sections: QuickGeneratedSection[] = [];
  for (const spec of DUMP_SECTIONS) {
    const bucketRows = grouped.get(spec.bucket) ?? [];
    if (!bucketRows.length) continue;
    const questions: QuickWorksheetQuestion[] = bucketRows.map((row) => {
        const question: QuickWorksheetQuestion = {
          kbQuestionId: row.id,
          position,
          sectionId: spec.id,
          sectionLabel: spec.label,
          questionType: spec.questionType,
          marks: spec.marksPerQuestion,
          prompt: row.body,
          answer: row.answer,
          options: row.options,
          subQuestions: row.subQuestions,
          casePassage: row.casePassage,
          primaryConcept: row.primaryConcept,
          bloomLevel: row.bloomLevel,
          difficulty: row.difficulty,
          chapterNumber: row.chapterNumber,
          metadata: {
            documentId: row.documentId,
            reasoningGraph: row.reasoningGraph,
            dumpAllNewIngest: true,
            ...kbFiguresToWorksheetMeta(row),
          },
        };
        position += 1;
        return question;
    });
    sections.push({
      id: spec.id,
      label: spec.label,
      questionType: spec.questionType,
      marksPerQuestion: spec.marksPerQuestion,
      sectionPoints: questions.length * spec.marksPerQuestion,
      questions,
    });
  }

  const itemCount = sections.reduce((sum, section) => sum + section.questions.length, 0);
  const totalPoints = sections.reduce((sum, section) => sum + section.sectionPoints, 0);
  const title =
    request.bookTitle?.trim() || `Class ${request.classLevel} ${request.subject} Worksheet`;

  return {
    mode: 'quick',
    title,
    classLevel: request.classLevel,
    subject: request.subject,
    difficulty: request.difficulty,
    summary: {
      sectionCount: sections.length,
      itemCount,
      totalPoints,
    },
    sections,
    coverageReport: [],
    validation: { passed: itemCount > 0, warnings: [], checks: { dumpAllNewIngest: true } },
  };
}
