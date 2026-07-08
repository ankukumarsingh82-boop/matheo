import type { WorksheetDraft, WorksheetQuestion } from '../queries';
import type {
  WorksheetDocument,
  WorksheetQuestionItem,
  WorksheetQuestionOption,
  WorksheetQuestionSnapshot,
  WorksheetQuestionSource,
  WorksheetQuestionType,
  WorksheetSection,
} from './worksheet-document';

type SectionMeta = {
  id: string;
  label: string;
  questionType?: string;
  marksPerQuestion: number;
  sectionPoints?: number;
};

const MATHEO_TO_REFERENCE_TYPE: Record<string, WorksheetQuestionType> = {
  mcq: 'mcq',
  very_short: 'short_answer',
  short: 'short_answer',
  long: 'long_answer',
  case_study: 'case_study',
  short_answer: 'short_answer',
  long_answer: 'long_answer',
};

function formatClassLevel(gradeLevel: string | null | undefined): string | null {
  if (!gradeLevel) return null;
  return gradeLevel.replace(/^CLASS_/, 'Class ').replace(/_/g, ' ');
}

function resolveQuestionType(question: WorksheetQuestion, sectionType?: string): WorksheetQuestionType {
  const meta = (question.metadata ?? {}) as Record<string, unknown>;
  const raw = String(meta.questionType ?? sectionType ?? question.kind ?? 'short').toLowerCase();
  if (raw === 'mcq' || question.kind === 'MCQ') return 'mcq';
  return MATHEO_TO_REFERENCE_TYPE[raw] ?? 'short_answer';
}

function parseOptions(options: unknown): WorksheetQuestionOption[] | undefined {
  if (!options) return undefined;

  if (Array.isArray(options)) {
    return options
      .map((entry, index) => {
        if (typeof entry === 'string') {
          return { key: String.fromCharCode(65 + index), text: entry };
        }
        if (entry && typeof entry === 'object') {
          const row = entry as Record<string, unknown>;
          return {
            key: String(row.key ?? String.fromCharCode(65 + index)),
            text: String(row.text ?? row.label ?? row.value ?? ''),
          };
        }
        return null;
      })
      .filter((row): row is WorksheetQuestionOption => Boolean(row?.text));
  }

  if (typeof options === 'object' && options !== null) {
    const obj = options as Record<string, unknown>;
    if (Array.isArray(obj.choices)) {
      return parseOptions(obj.choices);
    }
    const entries = Object.entries(obj).filter(([, value]) => typeof value === 'string');
    if (entries.length >= 2) {
      return entries.map(([key, text]) => ({ key: key.toUpperCase(), text: String(text) }));
    }
  }

  return undefined;
}

function parseSolutionSteps(solution: unknown): string[] {
  if (!solution) return [];
  if (typeof solution === 'string') return [solution];
  if (typeof solution === 'object' && solution !== null) {
    const obj = solution as Record<string, unknown>;
    if (Array.isArray(obj.steps)) return obj.steps.map(String).filter(Boolean);
    if (Array.isArray(obj.solutionSteps)) return obj.solutionSteps.map(String).filter(Boolean);
  }
  return [];
}

function resolveCorrectOption(answer: string | null, options?: WorksheetQuestionOption[]): string | undefined {
  if (!answer || !options?.length) return undefined;
  const trimmed = answer.trim();
  if (/^[A-D]$/i.test(trimmed)) return trimmed.toUpperCase();
  const match = options.find((option) => option.text.trim() === trimmed);
  return match?.key;
}

function questionSource(draft: WorksheetDraft): WorksheetQuestionSource {
  const mode = (draft.metadata as Record<string, unknown> | null)?.mode;
  return mode === 'quick' ? 'generated' : 'kb';
}

function questionToSnapshot(
  question: WorksheetQuestion,
  source: WorksheetQuestionSource,
  sectionType?: string,
  marksPerQuestion?: number,
): WorksheetQuestionSnapshot {
  const options = parseOptions(question.options);
  const questionType = resolveQuestionType(question, sectionType);
  const meta = (question.metadata ?? {}) as Record<string, unknown>;

  return {
    id: question.id ?? `q-${question.position}`,
    source,
    body: question.prompt,
    questionType,
    options,
    correctOption: resolveCorrectOption(question.answer, options),
    answer: question.answer ?? undefined,
    solutionSteps: parseSolutionSteps(question.solution),
    marks: question.marks ?? marksPerQuestion,
    meta: {
      documentId: meta.documentId ? String(meta.documentId) : undefined,
      chapterNumber: typeof meta.chapterNumber === 'number' ? meta.chapterNumber : undefined,
      sourceBook: question.sourceLabel ?? undefined,
      questionNumber: meta.kbQuestionId ? String(meta.kbQuestionId) : undefined,
    },
  };
}

function snapshotToItem(snapshot: WorksheetQuestionSnapshot, order: number): WorksheetQuestionItem {
  return {
    id: snapshot.id,
    source: snapshot.source,
    originalContent: snapshot,
    marks: snapshot.marks ?? 1,
    order,
  };
}

function buildSectionsFromMetadata(
  draft: WorksheetDraft,
  sectionsMeta: SectionMeta[],
  source: WorksheetQuestionSource,
): WorksheetSection[] {
  return sectionsMeta.map((section) => {
    const sectionQuestions = draft.questions
      .filter((question) => {
        const meta = (question.metadata ?? {}) as Record<string, unknown>;
        return meta.sectionId === section.id;
      })
      .sort((a, b) => a.position - b.position);

    return {
      id: section.id,
      label: section.label,
      marksPerQuestion: section.marksPerQuestion,
      questions: sectionQuestions.map((question, index) =>
        snapshotToItem(
          questionToSnapshot(question, source, section.questionType, section.marksPerQuestion),
          index,
        ),
      ),
    };
  });
}

function buildFallbackSections(draft: WorksheetDraft, source: WorksheetQuestionSource): WorksheetSection[] {
  const sorted = [...draft.questions].sort((a, b) => a.position - b.position);
  if (!sorted.length) return [];

  return [
    {
      id: 'section-default',
      label: 'Questions',
      marksPerQuestion: sorted[0]?.marks ?? 1,
      questions: sorted.map((question, index) =>
        snapshotToItem(questionToSnapshot(question, source), index),
      ),
    },
  ];
}

export function toWorksheetDocument(draft: WorksheetDraft): WorksheetDocument {
  const metadata = (draft.metadata ?? {}) as Record<string, unknown>;
  const sectionsMeta = Array.isArray(metadata.sections) ? (metadata.sections as SectionMeta[]) : [];
  const source = questionSource(draft);

  const sections = sectionsMeta.length
    ? buildSectionsFromMetadata(draft, sectionsMeta, source)
    : buildFallbackSections(draft, source);

  return {
    id: draft.id,
    title: draft.title,
    classLevel: formatClassLevel(draft.gradeLevel),
    subject: draft.subject,
    instructions: draft.instructions,
    sections,
    createdAt: draft.publishedAt ?? new Date().toISOString(),
    updatedAt: draft.publishedAt ?? new Date().toISOString(),
  };
}

function mapQuestionTypeToKind(questionType: WorksheetQuestionType): string {
  switch (questionType) {
    case 'mcq':
      return 'MCQ';
    case 'short_answer':
      return 'SHORT_ANSWER';
    case 'long_answer':
    case 'case_study':
      return 'LONG_ANSWER';
    default:
      return 'FREE_RESPONSE';
  }
}

/** API payload — omit client-only fields (e.g. question id) rejected by ValidationPipe. */
export function documentToWorksheetQuestions(doc: WorksheetDocument): WorksheetQuestion[] {
  const questions: WorksheetQuestion[] = [];
  let position = 0;

  for (const section of doc.sections) {
    for (const item of section.questions) {
      const content = item.editedContent ?? item.originalContent;
      questions.push({
        position,
        kind: mapQuestionTypeToKind(content.questionType),
        questionRef: null,
        prompt: content.body,
        answer: content.correctOption ?? content.answer ?? null,
        marks: item.marks,
        sourceLabel: content.meta.sourceBook ?? null,
        options: content.options?.length ? { choices: content.options } : null,
        solution: content.solutionSteps?.length ? { steps: content.solutionSteps } : null,
        metadata: {
          sectionId: section.id,
          questionType: content.questionType,
        },
      });
      position += 1;
    }
  }

  return questions;
}

export function documentToSectionMetadata(doc: WorksheetDocument) {
  return doc.sections.map((section) => ({
    id: section.id,
    label: section.label,
    questionType: section.questions[0]?.originalContent.questionType ?? 'short_answer',
    marksPerQuestion: section.marksPerQuestion,
    sectionPoints: section.questions.reduce((sum, q) => sum + q.marks, 0),
  }));
}
