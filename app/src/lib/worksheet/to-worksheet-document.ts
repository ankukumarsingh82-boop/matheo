import type { WorksheetDraft, WorksheetQuestion } from '../queries';
import { CASE_STUDY_MAX_SUBPARTS, parseCaseStudySubQuestions } from './case-study-parts';
import { isPersistedQuestionId } from './parse-marks-input';
import { parseMcqBody, parseWorksheetQuestionOptions, stripLeadingQuestionNumber } from './parse-question-options';
import {
  applyAssertionReasonOptions,
  extractMcqOptionsByLabelBoundaries,
  mcqBoundaryOptionsAreReliable,
  mcqOptionsLookTruncated,
  sanitizeMcqStem,
  stripMcqOptionsFromPrompt,
} from './mcq-body-parser';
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

function parseOrBranches(
  raw: unknown,
): Array<{ label: string; text: string; subParts?: string[] }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const branches = raw
    .map((entry, index) => {
      const branch = (entry ?? {}) as Record<string, unknown>;
      const text = typeof branch.text === 'string' ? branch.text.trim() : '';
      const label =
        typeof branch.label === 'string' && branch.label.trim()
          ? branch.label.trim()
          : index === 0
            ? 'A'
            : 'B';
      const subParts = Array.isArray(branch.subParts)
        ? branch.subParts.map((part) => String(part).trim()).filter(Boolean)
        : undefined;
      return text ? { label, text, ...(subParts?.length ? { subParts } : {}) } : null;
    })
    .filter(
      (branch): branch is { label: string; text: string; subParts?: string[] } =>
        branch != null,
    );
  return branches.length === 2 ? branches : undefined;
}

function questionSource(draft: WorksheetDraft): WorksheetQuestionSource {
  const mode = (draft.metadata as Record<string, unknown> | null)?.mode;
  return mode === 'quick' || mode === 'custom-select' ? 'generated' : 'kb';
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

  const assertionReason = applyAssertionReasonOptions(body);
  if (assertionReason) {
    options = assertionReason.options;
    body = assertionReason.stem.trim() || body;
    resolvedQuestionType = 'mcq';
  } else {
    const needsMcqReparse = !options?.length || /\\qquad/i.test(body);
    if (needsMcqReparse) {
      const parsedMcq = parseMcqBody(body);
      if (
        (parsedMcq?.options.length ?? 0) >= 2 &&
        !mcqOptionsLookTruncated(parsedMcq!.options)
      ) {
        options = parsedMcq!.options;
        body = parsedMcq!.stem.trim() || body;
        resolvedQuestionType = 'mcq';
      } else {
        const fromBody = parseWorksheetQuestionOptions(null, body, 'mcq', question.kind);
        const boundary = fromBody?.length
          ? fromBody
          : extractMcqOptionsByLabelBoundaries(body);
        if (mcqBoundaryOptionsAreReliable(boundary, body)) {
          options = boundary;
          body = stripMcqOptionsFromPrompt(body, boundary);
          if (/\\qquad/i.test(body)) {
            const cut = body.search(/\\qquad/i);
            body = cut >= 0 ? body.slice(0, cut).trim() : body;
          }
          body = sanitizeMcqStem(body);
          resolvedQuestionType = 'mcq';
        }
      }
    } else if (options && options.length >= 2) {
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

  // Case study: keep an empty stem when the passage is already shown above
  // the card, so the prompt is not duplicated.
  if (
    resolvedQuestionType === 'case_study' &&
    subParts.length > 0 &&
    !body.trim()
  ) {
    const passageText =
      typeof meta.passage === 'string' ? meta.passage.trim() : '';
    if (!passageText) {
      body = question.prompt;
    }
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
      orBranches: parseOrBranches(meta.orBranches),
      validationIssues: Array.isArray(meta.validationIssues)
        ? meta.validationIssues.map(String).filter(Boolean)
        : undefined,
      needsDiagram: Boolean(
        meta.needsDiagram ||
          (typeof meta.diagramText === 'string' && meta.diagramText.trim()) ||
          (Array.isArray(meta.diagramImageUrls) && meta.diagramImageUrls.length > 0) ||
          (Array.isArray(meta.diagrams) && meta.diagrams.length > 0),
      ),
      diagramText:
        typeof meta.diagramText === 'string' && meta.diagramText.trim()
          ? meta.diagramText
          : undefined,
      diagramSvg:
        typeof meta.diagramSvg === 'string' && meta.diagramSvg.trim()
          ? meta.diagramSvg
          : undefined,
      diagramImageUrls: Array.isArray(meta.diagramImageUrls)
        ? meta.diagramImageUrls.map(String).map((url) => url.trim()).filter(Boolean)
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
              const diagramSvg =
                typeof diagram.diagramSvg === 'string' && diagram.diagramSvg.trim()
                  ? diagram.diagramSvg
                  : null;
              const diagramImageUrl =
                typeof diagram.diagramImageUrl === 'string' && diagram.diagramImageUrl.trim()
                  ? diagram.diagramImageUrl.trim()
                  : null;
              if (!diagramText && !diagramSvg && !diagramImageUrl) return null;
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
                diagramText: diagramText || undefined,
                diagramSvg,
                diagramImageUrl,
                diagramVerifyStatus,
                assetId:
                  typeof diagram.assetId === 'string' && diagram.assetId.trim()
                    ? diagram.assetId.trim()
                    : null,
                lowConfidence: Boolean(diagram.lowConfidence),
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

/** Single PDF-order section — used for teacher uploads (new + legacy type-bucketed drafts). */
function buildPdfOrderSections(
  draft: WorksheetDraft,
  sectionsMeta: SectionMeta[],
  source: WorksheetQuestionSource,
): WorksheetSection[] {
  const sorted = [...draft.questions].sort((a, b) => a.position - b.position);
  if (!sorted.length) return [];

  const pdfMeta = sectionsMeta.find((section) => section.id === 'section-pdf');
  const label =
    pdfMeta?.label ??
    (sectionsMeta.length === 1 ? sectionsMeta[0].label : 'Questions');
  const marksPerQuestion =
    pdfMeta?.marksPerQuestion ??
    sectionsMeta[0]?.marksPerQuestion ??
    sorted[0]?.marks ??
    5;

  return [
    {
      id: 'section-pdf',
      label,
      marksPerQuestion,
      questions: sorted.map((question, index) => {
        const meta = (question.metadata ?? {}) as Record<string, unknown>;
        const sectionType =
          typeof meta.questionType === 'string' ? meta.questionType : undefined;
        return snapshotToItem(
          questionToSnapshot(question, source, sectionType, marksPerQuestion),
          index,
        );
      }),
    },
  ];
}

function shouldPreservePdfOrder(draft: WorksheetDraft, sectionsMeta: SectionMeta[]): boolean {
  if (draft.sourceKind === 'TEACHER_UPLOAD') return true;
  const metadata = (draft.metadata ?? {}) as Record<string, unknown>;
  if (metadata.extractionPipeline === 'layout-v1') return true;
  if (metadata.mode === 'upload') return true;
  if (sectionsMeta.some((section) => section.id === 'section-pdf' || section.questionType === 'mixed')) {
    return true;
  }
  return false;
}

export function toWorksheetDocument(draft: WorksheetDraft): WorksheetDocument {
  const metadata = (draft.metadata ?? {}) as Record<string, unknown>;
  const sectionsMeta = Array.isArray(metadata.sections) ? (metadata.sections as SectionMeta[]) : [];
  const source = questionSource(draft);

  const sections = shouldPreservePdfOrder(draft, sectionsMeta)
    ? buildPdfOrderSections(draft, sectionsMeta, source)
    : sectionsMeta.length
      ? buildSectionsFromMetadata(draft, sectionsMeta, source)
      : buildFallbackSections(draft, source);

  return {
    id: draft.id,
    title: resolveWorksheetDisplayTitle(draft),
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

/** API payload — include persisted question ids so PATCH upserts instead of recreating rows. */
export function documentToWorksheetQuestions(doc: WorksheetDocument): WorksheetQuestion[] {
  const questions: WorksheetQuestion[] = [];
  let position = 0;

  for (const section of doc.sections) {
    for (const item of section.questions) {
      const content = item.editedContent ?? item.originalContent;
      questions.push({
        ...(isPersistedQuestionId(item.id) ? { id: item.id } : null),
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
          orBranches: content.meta.orBranches,
          subQuestions: content.subParts?.length ? content.subParts : undefined,
          validationIssues: content.meta.validationIssues,
          needsDiagram: content.meta.needsDiagram,
          diagramText: content.meta.diagramText,
          diagramSvg: content.meta.diagramSvg,
          diagramImageUrls: content.meta.diagramImageUrls,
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
  return doc.sections.map((section) => {
    const firstMarks = section.questions[0]?.marks;
    const marksUniform =
      section.questions.length > 0 &&
      section.questions.every((question) => question.marks === firstMarks);
    return {
      id: section.id,
      label: section.label,
      questionType:
        section.id === 'section-pdf' || section.id === 'section-default'
          ? 'mixed'
          : section.questions[0]?.originalContent.questionType ?? 'short_answer',
      marksPerQuestion: marksUniform ? firstMarks : section.marksPerQuestion,
      sectionPoints: section.questions.reduce((sum, q) => sum + q.marks, 0),
    };
  });
}
