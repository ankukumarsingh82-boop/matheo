import type { WorksheetDraft, WorksheetQuestion } from '../queries';
import { CASE_STUDY_MAX_SUBPARTS, parseCaseStudySubQuestions } from './case-study-parts';
import { parseMcqBody, parseWorksheetQuestionOptions, stripLeadingQuestionNumber } from './parse-question-options';
import { resolveWorksheetDisplayTitle } from './worksheet-title';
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

function parseOptions(
  options: unknown,
  prompt?: string,
  questionType?: string,
  kind?: string,
) {
  return parseWorksheetQuestionOptions(options, prompt, questionType, kind);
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
  const questionType = resolveQuestionType(question, sectionType);
  const meta = (question.metadata ?? {}) as Record<string, unknown>;
  const rawQuestionType = String(meta.questionType ?? sectionType ?? question.kind ?? '');
  let options = parseOptions(question.options, question.prompt, rawQuestionType, question.kind);
  let body = question.prompt;
  let resolvedQuestionType = questionType;
  const originalQuestionNumber =
    typeof meta.originalQuestionNumber === 'string'
      ? meta.originalQuestionNumber
      : undefined;

  const needsMcqReparse = !options?.length || /\\qquad/i.test(body);
  if (needsMcqReparse) {
    const parsedMcq = parseMcqBody(body);
    if (parsedMcq?.options.length) {
      options = parsedMcq.options;
      body = parsedMcq.stem.trim() || body;
      resolvedQuestionType = 'mcq';
    }
  }

  body = stripLeadingQuestionNumber(body, originalQuestionNumber);

  const subPartsFromSolution = parseCaseStudySubQuestions(question.solution, {
    maxParts: CASE_STUDY_MAX_SUBPARTS,
  });
  const subPartsFromMeta = parseCaseStudySubQuestions(meta.subQuestions, {
    maxParts: CASE_STUDY_MAX_SUBPARTS,
  });
  const subParts =
    resolvedQuestionType === 'case_study'
      ? subPartsFromSolution.length
        ? subPartsFromSolution
        : subPartsFromMeta
      : [];

  // Case study: keep the stem as the question body (CBSE style); avoid empty "23. [5]" row.
  if (resolvedQuestionType === 'case_study' && subParts.length > 0 && !body.trim()) {
    body = typeof meta.passage === 'string' ? meta.passage : question.prompt;
  }

  return {
    id: question.id ?? `q-${question.position}`,
    source,
    body,
    questionType: resolvedQuestionType,
    options,
    correctOption: resolveCorrectOption(question.answer, options),
    answer: question.answer ?? undefined,
    solutionSteps: parseSolutionSteps(question.solution),
    subParts: subParts.length ? subParts : undefined,
    marks: question.marks ?? marksPerQuestion,
    meta: {
      documentId: meta.documentId ? String(meta.documentId) : undefined,
      chapterNumber: typeof meta.chapterNumber === 'number' ? meta.chapterNumber : undefined,
      sourceBook: question.sourceLabel ?? undefined,
      questionNumber: meta.kbQuestionId ? String(meta.kbQuestionId) : undefined,
      originalQuestionNumber,
      extractionConfidence:
        typeof meta.extractionConfidence === 'number' ? meta.extractionConfidence : undefined,
      passage: typeof meta.passage === 'string' && meta.passage.trim() ? meta.passage : undefined,
      validationIssues: Array.isArray(meta.validationIssues)
        ? meta.validationIssues.map(String).filter(Boolean)
        : undefined,
      diagramText:
        typeof meta.diagramText === 'string' && meta.diagramText.trim()
          ? meta.diagramText
          : undefined,
      diagramSvg:
        typeof meta.diagramSvg === 'string' && meta.diagramSvg.trim()
          ? meta.diagramSvg
          : undefined,
      diagramVerifyStatus:
        meta.diagramVerifyStatus === 'matched' ||
        meta.diagramVerifyStatus === 'failed' ||
        meta.diagramVerifyStatus === 'skipped'
          ? meta.diagramVerifyStatus
          : undefined,
      diagrams: Array.isArray(meta.diagrams)
        ? meta.diagrams
            .map((raw) => {
              const diagram = (raw ?? {}) as Record<string, unknown>;
              const diagramText =
                typeof diagram.diagramText === 'string' ? diagram.diagramText.trim() : '';
              if (!diagramText) return null;
              const status = diagram.diagramVerifyStatus;
              const diagramVerifyStatus: 'matched' | 'failed' | 'skipped' =
                status === 'matched' || status === 'failed' || status === 'skipped'
                  ? status
                  : 'skipped';
              return {
                label:
                  typeof diagram.label === 'string' && diagram.label.trim()
                    ? diagram.label.trim()
                    : null,
                diagramText,
                diagramSvg:
                  typeof diagram.diagramSvg === 'string' && diagram.diagramSvg.trim()
                    ? diagram.diagramSvg
                    : null,
                diagramVerifyStatus,
              };
            })
            .filter((diagram): diagram is NonNullable<typeof diagram> => diagram != null)
        : undefined,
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

  const sortedSections = sections;

  return {
    id: draft.id,
    title: resolveWorksheetDisplayTitle(draft),
    classLevel: formatClassLevel(draft.gradeLevel),
    subject: draft.subject,
    instructions: draft.instructions,
    sections: sortedSections,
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
        solution: content.subParts?.length
          ? { subParts: content.subParts }
          : content.solutionSteps?.length
            ? { steps: content.solutionSteps }
            : null,
        metadata: {
          sectionId: section.id,
          questionType: content.questionType,
          extractionConfidence: content.meta.extractionConfidence,
          originalQuestionNumber: content.meta.originalQuestionNumber,
          passage: content.meta.passage,
          subQuestions: content.subParts?.length ? content.subParts : undefined,
          validationIssues: content.meta.validationIssues,
          diagramText: content.meta.diagramText,
          diagramSvg: content.meta.diagramSvg,
          diagramVerifyStatus: content.meta.diagramVerifyStatus,
          diagrams: content.meta.diagrams,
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
