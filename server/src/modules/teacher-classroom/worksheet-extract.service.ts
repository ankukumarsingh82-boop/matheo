import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { filterExamHeaderQuestions, isExamHeaderPrompt } from '../assignment-grading/grading-setup.mapper';
import { correctorSubject } from '../../common/subject';
import { isMcqBody, parseMcqBody, stripLeadingQuestionNumber, extractMcqOptionsByLabelBoundaries, stripMcqOptionsFromPrompt, applyAssertionReasonOptions, mergeValidationIssues, isInternalChoiceBody, mcqBoundaryOptionsAreReliable } from './mcq-body-parser';
import { normalizeCaseStudyLabel } from './case-study-parts.util';
import { gateQuestionLatex } from './latex-render-gate';
import type { ExtractedWorksheetQuestion } from './worksheet-section-builder';
import { uniqueWorksheetDiagrams } from './worksheet-diagram-meta';

const MAX_BYTES = 12 * 1024 * 1024;
/** Cap on unique top-level (parent) question numbers, not flat item count —
 *  case-study subparts like 36(i)/36(ii) share one parent slot. */
const MAX_QUESTION_PARENTS = Math.max(
  1,
  Number(process.env.WORKSHEET_MAX_QUESTION_PARENTS ?? 80) || 80,
);
const MAX_UPLOAD_FILES = 40;

const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const PDF_MIME = 'application/pdf';

export const CORRECTOR_OFFLINE_MESSAGE =
  'AI extract service is not running on port 8030. Start it with `docker compose up -d corrector`, then retry.';

/** Parent = leading digits of the board question number: "36(ii)" → "36". */
export function parentQuestionNumberOf(item: {
  originalQuestionNumber?: string;
  questionNumber?: string;
}): string {
  const raw = (item.originalQuestionNumber ?? item.questionNumber ?? '').trim();
  const match = raw.match(/^(\d+)/);
  return match ? match[1] : raw;
}

/** True for board labels like "38(i)", "38 (ii)", "38.i". */
export function isCaseStudySubpartLabel(label?: string | null): boolean {
  if (!label?.trim()) return false;
  return /^\d+\s*[.(]\s*(?:i{1,3}|iv|v|vi{0,3}|ix|x|[a-d])\)?\.?\s*$/i.test(label.trim());
}

/** Bare board parent like "38" (no roman / letter suffix). */
export function isBareParentLabel(label?: string | null): boolean {
  return /^\d+$/.test((label ?? '').trim());
}

type CaseStudySubQuestion = {
  body: string;
  questionNumber?: string;
  marks?: number | null;
};

const ROMAN_MARKER_RE = /\(\s*(i{1,3}|iv|v|vi{0,3}|ix|x)\s*\)/gi;
const CASE_STUDY_DIRECTIVE_RE =
  /Based on (the )?(above|given) information[^.]*[.:]/gi;

/** Directive line for the case-study stem; never equal to the passage. */
export function caseStudyDirectiveOrEmpty(
  source: string | undefined,
  passage: string,
): string {
  const haystack = source ?? '';
  const matches = [...haystack.matchAll(CASE_STUDY_DIRECTIVE_RE)];
  const last = matches.at(-1)?.[0]?.trim() ?? '';
  const trimmedPassage = passage.trim();
  if (last && last !== trimmedPassage) return last;
  return '';
}

function findRomanMarkers(text: string): Array<{ roman: string; index: number }> {
  const found: Array<{ roman: string; index: number }> = [];
  const re = new RegExp(ROMAN_MARKER_RE.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    found.push({ roman: match[1]!.toLowerCase(), index: match.index });
  }
  return found;
}

function serializeOrBranches(
  branches: Array<{ label: string; text: string; subParts?: string[] }>,
): string {
  return branches
    .map((branch, index) => {
      const label = branch.label.replace(/^\(+/, '').replace(/\)+$/, '').trim() ||
        (index === 0 ? 'a' : 'b');
      const extras = (branch.subParts ?? []).filter((part) => {
        const needle = part.replace(/\s+/g, ' ').trim().toLowerCase();
        return needle && !branch.text.replace(/\s+/g, ' ').toLowerCase().includes(needle);
      });
      const text = extras.length ? `${branch.text.trim()}\n${extras.join('\n')}` : branch.text.trim();
      const stripped = text.replace(
        new RegExp(
          `^\\s*\\(?\\(?${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)?\\)?[.):]?\\s*`,
          'i',
        ),
        '',
      );
      return `(${label}) ${stripped}`.trim();
    })
    .join('\nOR\n');
}

function normalizeExtractText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function bodyDuplicatesSubparts(
  body: string,
  subQuestions: Array<{ body: string; questionNumber?: string }>,
): boolean {
  if (!body.trim() || subQuestions.length < 2) return false;
  const bodyNorm = normalizeExtractText(body);
  if (
    !subQuestions.every(
      (part) => part.body && bodyNorm.includes(normalizeExtractText(part.body)),
    )
  ) {
    return false;
  }
  const joined = subQuestions
    .map((part) =>
      part.questionNumber ? `(${part.questionNumber}) ${part.body}` : part.body,
    )
    .join('\n');
  const joinedNorm = normalizeExtractText(joined);
  if (!joinedNorm.length) return false;
  const ratio = bodyNorm.length / joinedNorm.length;
  return ratio >= 0.9 && ratio <= 1.1;
}

const FIG_DISPLAY_STRIP_RE = /\[\s*FIG[_ ]?[\w?]*\s*\]/gi;

function stripFigDisplayTokens(text: string | undefined | null): string {
  if (!text) return '';
  return text
    .replace(FIG_DISPLAY_STRIP_RE, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function bodyForSubpart(item: ExtractedWorksheetQuestion): string {
  if (item.orBranches?.length === 2) {
    return serializeOrBranches(item.orBranches);
  }
  return (item.body ?? '').trim();
}

function subpartsFromMember(
  item: ExtractedWorksheetQuestion,
  partIndex: number,
): CaseStudySubQuestion[] {
  if (item.subQuestions?.length) {
    return item.subQuestions.map((part, index) => ({
      body: (part.body ?? '').trim(),
      questionNumber:
        part.questionNumber ?? normalizeCaseStudyLabel(undefined, index),
      marks:
        typeof part.marks === 'number' && Number.isFinite(part.marks)
          ? part.marks
          : null,
    }));
  }
  return [
    {
      body: bodyForSubpart(item),
      questionNumber: normalizeCaseStudyLabel(
        item.originalQuestionNumber,
        partIndex,
      ),
      marks:
        typeof item.marks === 'number' && Number.isFinite(item.marks)
          ? item.marks
          : null,
    },
  ];
}

/**
 * Nest bare-parent extracts whose body already contains (i)/(ii)/(iii) into
 * KB-shaped case_study + subQuestions (covers unsplit corrector output).
 */
export function normalizeUnsplitCaseStudies(
  questions: ExtractedWorksheetQuestion[],
): ExtractedWorksheetQuestion[] {
  return questions.map((question) => {
    if ((question.subQuestions?.length ?? 0) >= 2) {
      const existingPassage = (question.passage ?? '').trim();
      const existingBody = (question.body ?? '').trim();
      return {
        ...question,
        body:
          existingPassage && existingBody === existingPassage
            ? caseStudyDirectiveOrEmpty(
                `${question.passage ?? ''}\n${question.body ?? ''}`,
                existingPassage,
              )
            : question.body,
        questionType: 'case_study',
        originalQuestionNumber: parentQuestionNumberOf(question),
        questionNumber: parentQuestionNumberOf(question),
        orBranches: undefined,
      };
    }

    const label = question.originalQuestionNumber ?? question.questionNumber;
    const type = (question.questionType ?? '').toLowerCase();
    const bareOrCaseStudy = isBareParentLabel(label) || type === 'case_study';
    if (!bareOrCaseStudy) return question;

    // A top-level internal-choice (OR) question is never an unsplit case study,
    // even when a branch contains (i)/(ii) sub-items. Only real case studies
    // (already typed case_study by the corrector) may proceed with orBranches set.
    if (question.orBranches?.length === 2 && type !== 'case_study') {
      return question;
    }

    // Top-level OR (no roman subparts): leave alone.
    const markers = findRomanMarkers(question.body ?? '');
    if (markers.length < 2) return question;

    let passage = question.passage?.trim() || '';
    const preamble = (question.body ?? '').slice(0, markers[0]!.index).trim();
    if (!passage && preamble.length >= 40) {
      passage = preamble;
    }
    if (!passage && type !== 'case_study') return question;

    const subQuestions: CaseStudySubQuestion[] = markers
      .map((marker, index) => {
        const end =
          index + 1 < markers.length
            ? markers[index + 1]!.index
            : (question.body ?? '').length;
        let chunk = (question.body ?? '').slice(marker.index, end).trim();
        chunk = chunk
          .replace(/^\(\s*(i{1,3}|iv|v|vi{0,3}|ix|x)\s*\)\s*/i, '')
          .trim();
        return {
          body: chunk,
          questionNumber: `(${marker.roman})`,
          marks: null as number | null,
        };
      })
      .filter((part) => Boolean(part.body));

    if (subQuestions.length < 2) return question;

    const parent = parentQuestionNumberOf(question);
    const resolvedPassage = passage || question.passage || '';
    return {
      ...question,
      body: caseStudyDirectiveOrEmpty(
        `${preamble}\n${question.body ?? ''}`,
        resolvedPassage,
      ),
      passage: resolvedPassage || undefined,
      questionType: 'case_study',
      originalQuestionNumber: parent,
      questionNumber: parent,
      subQuestions,
      orBranches: undefined,
    };
  });
}

/**
 * Copy a shared passage onto same-parent siblings that lack one so merge
 * grouping can see the full case-study cluster.
 */
export function propagateCaseStudyPassages(
  questions: ExtractedWorksheetQuestion[],
): ExtractedWorksheetQuestion[] {
  const result = questions.map((question) => ({ ...question }));
  let index = 0;
  while (index < result.length) {
    const parent = parentQuestionNumberOf(result[index]!);
    let end = index + 1;
    while (
      end < result.length &&
      parentQuestionNumberOf(result[end]!) === parent
    ) {
      end += 1;
    }

    const group = result.slice(index, end);
    const sharedPassage = group.map((item) => item.passage?.trim()).find(Boolean);
    if (sharedPassage && group.length >= 2) {
      const looksLikeCaseStudy = group.some((item) => {
        const label = item.originalQuestionNumber ?? item.questionNumber;
        return (
          isCaseStudySubpartLabel(label) ||
          (item.questionType ?? '').toLowerCase() === 'case_study' ||
          (item.subQuestions?.length ?? 0) > 0 ||
          Boolean(item.passage?.trim())
        );
      });
      if (looksLikeCaseStudy) {
        for (let cursor = index; cursor < end; cursor += 1) {
          const item = result[cursor]!;
          if (item.passage?.trim()) continue;
          const label = item.originalQuestionNumber ?? item.questionNumber;
          if (
            isCaseStudySubpartLabel(label) ||
            isBareParentLabel(label) ||
            item.orBranches?.length ||
            (item.questionType ?? '').toLowerCase() === 'case_study'
          ) {
            result[cursor] = { ...item, passage: sharedPassage };
          }
        }
      }
    }
    index = end;
  }
  return result;
}

function isCaseStudyMergeCandidate(question: ExtractedWorksheetQuestion): boolean {
  const label = question.originalQuestionNumber ?? question.questionNumber;
  const hasPassage = Boolean(question.passage?.trim());
  const type = (question.questionType ?? '').toLowerCase();
  const isCaseStudyType =
    type === 'case_study' || (question.subQuestions?.length ?? 0) > 0;
  const subpart = isCaseStudySubpartLabel(label);
  const bareParent = isBareParentLabel(label);

  // Top-level OR (Q21/Q34): keep standalone.
  if (
    question.orBranches?.length &&
    !hasPassage &&
    !subpart &&
    !isCaseStudyType
  ) {
    return false;
  }

  if (!hasPassage && !isCaseStudyType) return false;
  return subpart || bareParent || isCaseStudyType;
}

function buildMergedCaseStudy(
  group: ExtractedWorksheetQuestion[],
  parent: string,
): ExtractedWorksheetQuestion {
  const passage =
    group.map((item) => item.passage?.trim()).find(Boolean) ||
    group[0]!.body.trim();

  const subQuestions: CaseStudySubQuestion[] = [];
  for (const [partIndex, item] of group.entries()) {
    for (const part of subpartsFromMember(item, partIndex)) {
      if (part.body) subQuestions.push(part);
    }
  }

  const allMarksExplicit = subQuestions.every(
    (part) => typeof part.marks === 'number',
  );
  const marks = allMarksExplicit
    ? subQuestions.reduce((sum, part) => sum + (part.marks as number), 0)
    : undefined;

  const diagramImageUrls = [
    ...new Set(group.flatMap((item) => item.diagramImageUrls ?? []).filter(Boolean)),
  ];
  const diagrams = uniqueWorksheetDiagrams(group.flatMap((item) => item.diagrams ?? []));
  const referenceImages = group.flatMap((item) => item.referenceImages ?? []);
  const validationIssues = [
    ...new Set(group.flatMap((item) => item.validationIssues ?? [])),
  ];
  const confidences = group
    .map((item) => item.extractionConfidence)
    .filter((value): value is number => typeof value === 'number');

  const directiveSource = group
    .map((item) => `${item.passage ?? ''}\n${item.body ?? ''}`)
    .join('\n');

  return {
    id: group[0]!.id,
    body: caseStudyDirectiveOrEmpty(directiveSource, passage),
    questionType: 'case_study',
    questionNumber: parent,
    originalQuestionNumber: parent,
    passage,
    subQuestions,
    marks,
    extractionConfidence: confidences.length ? Math.min(...confidences) : undefined,
    validationIssues: validationIssues.length ? validationIssues : undefined,
    needsDiagram: false,
    diagramSvg: group.find((item) => item.diagramSvg)?.diagramSvg,
    diagramImageUrls: diagramImageUrls.length ? diagramImageUrls : undefined,
    diagramVerifyStatus: group.find((item) => item.diagramVerifyStatus)
      ?.diagramVerifyStatus,
    referenceImages: referenceImages.length ? referenceImages : undefined,
    diagrams: diagrams.length ? diagrams : undefined,
    orBranches: undefined,
  };
}

/**
 * Collapse consecutive case-study subparts that share a parent into one
 * KB-shaped question (passage + nested subQuestions). Includes OR third parts
 * by serializing branches into that subpart's body (never parent orBranches).
 */
export function mergeCaseStudySubparts(
  questions: ExtractedWorksheetQuestion[],
): ExtractedWorksheetQuestion[] {
  const result: ExtractedWorksheetQuestion[] = [];
  let index = 0;
  while (index < questions.length) {
    const current = questions[index]!;
    if (!isCaseStudyMergeCandidate(current)) {
      result.push(current);
      index += 1;
      continue;
    }

    const parent = parentQuestionNumberOf(current);
    const group: ExtractedWorksheetQuestion[] = [current];
    let cursor = index + 1;
    while (cursor < questions.length) {
      const next = questions[cursor]!;
      if (!isCaseStudyMergeCandidate(next)) break;
      if (parentQuestionNumberOf(next) !== parent) break;
      group.push(next);
      cursor += 1;
    }

    if (group.length < 2) {
      if (
        (current.questionType ?? '').toLowerCase() === 'case_study' &&
        (current.subQuestions?.length ?? 0) >= 2
      ) {
        result.push(buildMergedCaseStudy([current], parent));
      } else {
        result.push(current);
      }
      index += 1;
      continue;
    }

    result.push(buildMergedCaseStudy(group, parent));
    index = cursor;
  }
  return result;
}

/** Full Nest-side case-study shaping pipeline used at extract map time. */
export function shapeCaseStudyQuestions(
  questions: ExtractedWorksheetQuestion[],
): ExtractedWorksheetQuestion[] {
  return mergeCaseStudySubparts(
    propagateCaseStudyPassages(normalizeUnsplitCaseStudies(questions)),
  );
}

/**
 * Safety net: the shaping pipeline must never lose a paper question.
 * Any parent present in `mapped` (post-map, post-header-filter, post-cap input)
 * but absent from `shaped` output is re-inserted with its original rows,
 * positioned by ascending numeric parent order.
 */
export function restoreDroppedParents(
  mapped: ExtractedWorksheetQuestion[],
  shaped: ExtractedWorksheetQuestion[],
): ExtractedWorksheetQuestion[] {
  const shapedParents = new Set(shaped.map((q) => parentQuestionNumberOf(q)));
  const missing = mapped.filter(
    (q) => !shapedParents.has(parentQuestionNumberOf(q)),
  );
  if (!missing.length) return shaped;

  const result = [...shaped];
  for (const item of missing) {
    const parentNum = Number(parentQuestionNumberOf(item));
    const insertAt = Number.isFinite(parentNum)
      ? result.findIndex((q) => {
          const n = Number(parentQuestionNumberOf(q));
          return Number.isFinite(n) && n > parentNum;
        })
      : -1;
    if (insertAt === -1) result.push(item);
    else result.splice(insertAt, 0, item);
  }
  return result;
}

/**
 * Keep items while the number of unique parent question numbers stays within
 * `maxParents`. All subparts of an admitted parent travel together; parents
 * beyond the cap are dropped as a whole group.
 */
export function capByParentQuestionNumber<
  T extends { originalQuestionNumber?: string; questionNumber?: string },
>(items: T[], maxParents: number): T[] {
  const admitted = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const parent = parentQuestionNumberOf(item) || `__item_${result.length}`;
    if (!admitted.has(parent)) {
      if (admitted.size >= maxParents) continue;
      admitted.add(parent);
    }
    result.push(item);
  }
  return result;
}

export type CorrectorExtractedQuestion = {
  questionNumber?: string;
  originalQuestionNumber?: string;
  questionLabel?: string;
  question?: string;
  passage?: string | null;
  orBranches?: Array<{ label?: string; text?: string; subParts?: string[] }> | null;
  confidence?: number;
  validationIssues?: string[];
  questionType?: string;
  marks?: number | null;
  options?: Array<{ key?: string; text?: string }> | null;
  subQuestions?: Array<{
    body?: string;
    questionNumber?: string;
    marks?: number | null;
  }> | null;
  needsDiagram?: boolean;
  diagramText?: string | null;
  diagramSvg?: string | null;
  diagramImageUrls?: string[] | null;
  diagramVerifyStatus?: 'matched' | 'failed' | 'skipped' | null;
  boundAssetIds?: string[];
  referenceImages?: Array<{
    mimeType?: string;
    dataBase64?: string;
    label?: string | null;
  }> | null;
  diagrams?: Array<{
    label?: string | null;
    diagramText?: string;
    diagramSvg?: string | null;
    diagramImageUrl?: string | null;
    diagramVerifyStatus?: 'matched' | 'failed' | 'skipped' | null;
    assetId?: string | null;
    lowConfidence?: boolean;
    imageBase64?: string | null;
    mimeType?: string | null;
  }> | null;
};

export type CorrectorPageAsset = {
  id: string;
  type?: 'figure' | 'table';
  page?: number;
  confidence?: number;
  lowConfidence?: boolean;
  figLabel?: string | null;
  caption?: string | null;
  mimeType?: string;
  imageBase64?: string | null;
  bbox?: number[] | null;
};

export type CorrectorQuestionSetupResult = {
  questions: CorrectorExtractedQuestion[];
  questionPaperOcr: { text: string; confidence?: number | null };
  pageAssets?: CorrectorPageAsset[];
  extractionPipeline?: string;
};

export type CorrectorStreamEvent =
  | { type: 'stage'; node: string; stage: string }
  | { type: 'heartbeat'; stage: string }
  | { type: 'question_setup_result'; data: CorrectorQuestionSetupResult }
  | { type: 'error'; message: string };

@Injectable()
export class WorksheetExtractService {
  private readonly logger = new Logger(WorksheetExtractService.name);

  constructor(private readonly config: ConfigService) {}

  async assertCorrectorHealthy(): Promise<void> {
    try {
      const res = await fetch(`${this.correctorBaseUrl()}/health`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) {
        throw new Error(`health check failed (${res.status})`);
      }
    } catch (error) {
      throw new Error(this.correctorOfflineMessage(error));
    }
  }

  async extractQuestionsFromUpload(
    buffer: Buffer,
    mimeType: string,
    fileName: string,
    subject?: string,
  ): Promise<{ questions: ExtractedWorksheetQuestion[]; setup: CorrectorQuestionSetupResult }> {
    return this.extractQuestionsFromUploads([{ buffer, mimeType, fileName }], subject);
  }

  async extractQuestionsFromUploads(
    files: Array<{ buffer: Buffer; mimeType: string; fileName: string }>,
    subject?: string,
  ): Promise<{ questions: ExtractedWorksheetQuestion[]; setup: CorrectorQuestionSetupResult }> {
    if (!files.length) {
      throw new Error('Upload file is required.');
    }

    let setup: CorrectorQuestionSetupResult | null = null;
    for await (const line of this.streamExtractFromCorrectorFiles(files, subject)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const event = JSON.parse(trimmed) as CorrectorStreamEvent;
        if (event.type === 'question_setup_result') {
          setup = event.data;
          break;
        }
        if (event.type === 'error') {
          throw new Error(event.message);
        }
      } catch (error) {
        if (error instanceof SyntaxError) continue;
        throw error;
      }
    }

    if (!setup?.questions?.length) {
      throw new Error('No questions detected in the uploaded file.');
    }

    const questions = this.mapCorrectorSetupToExtractedQuestions(setup);
    if (!questions.length) {
      throw new Error('No questions detected in the uploaded file.');
    }
    return { questions, setup };
  }

  async *streamExtractFromCorrector(
    buffer: Buffer,
    mimeType: string,
    fileName: string,
    subject?: string,
  ): AsyncGenerator<string> {
    yield* this.streamExtractFromCorrectorFiles([{ buffer, mimeType, fileName }], subject);
  }

  async *streamExtractFromCorrectorFiles(
    files: Array<{ buffer: Buffer; mimeType: string; fileName: string }>,
    subject?: string,
  ): AsyncGenerator<string> {
    try {
      this.assertUploadFiles(files);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Upload file is required.';
      yield `${JSON.stringify({ type: 'error', message })}\n`;
      return;
    }

    const form = new FormData();
    for (const file of files) {
      form.append(
        'questionPaper',
        new Blob([file.buffer], { type: file.mimeType }),
        file.fileName || 'upload',
      );
    }
    form.set('stream', 'true');
    form.set('subject', correctorSubject(subject));

    const timeoutMs = this.config.get<number>('corrector.timeoutMs') ?? 600_000;
    const controller = new AbortController();
    const startedAt = Date.now();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const label = files.map((file) => file.fileName).join(', ');
    let lastStage = 'starting';

    try {
      const res = await fetch(`${this.correctorBaseUrl()}/corrector/extract-questions`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text();
        let message = res.statusText;
        try {
          const payload = JSON.parse(text) as { error?: string; message?: string };
          message = payload.error ?? payload.message ?? message;
        } catch {
          if (text.trim()) message = text.trim();
        }
        yield `${JSON.stringify({ type: 'error', message })}\n`;
        return;
      }

      if (!res.body) {
        yield `${JSON.stringify({ type: 'error', message: 'Corrector returned an empty stream.' })}\n`;
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const event = JSON.parse(line) as { type?: string; stage?: string; node?: string };
            if (event.type === 'stage' && typeof event.stage === 'string') {
              lastStage = event.node ? `${event.node}: ${event.stage}` : event.stage;
            } else if (event.type === 'heartbeat' && typeof event.stage === 'string') {
              lastStage = event.stage;
            }
          } catch {
            // forward opaque lines as-is
          }
          yield `${line.trim()}\n`;
        }
      }

      pending += decoder.decode();
      if (pending.trim()) yield `${pending.trim()}\n`;
    } catch (error) {
      const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? `Question extraction timed out after ${elapsedSec}s while ${lastStage}. ` +
            `The pipeline was still working — retry, or upload fewer pages if the paper is long.`
          : this.looksLikeCorrectorOffline(error)
            ? this.correctorOfflineMessage(error)
            : error instanceof Error
              ? error.message
              : 'Question extraction failed.';
      this.logger.warn(`Corrector stream failed for ${label}: ${message}`);
      yield `${JSON.stringify({ type: 'error', message })}\n`;
    } finally {
      clearTimeout(timeout);
    }
  }

  mapCorrectorSetupToExtractedQuestions(
    setup: CorrectorQuestionSetupResult,
  ): ExtractedWorksheetQuestion[] {
    if (setup.extractionPipeline === 'layout-v2') {
      return this.mapTrustedLayoutV2Questions(setup);
    }
    const mapped = setup.questions.map((item, index) => {
      const rawBody = (item.question ?? '').trim();
      const originalQuestionNumber =
        item.originalQuestionNumber ?? item.questionNumber ?? String(index + 1);
      const hasOrBranches =
        Array.isArray(item.orBranches) &&
        item.orBranches.filter((branch) => branch?.text?.trim()).length === 2;
      const detectedInternalChoice =
        hasOrBranches || isInternalChoiceBody(rawBody);
      const skipMcq = detectedInternalChoice;
      const assertionReason = skipMcq ? null : applyAssertionReasonOptions(rawBody);
      const parsedMcq = skipMcq ? null : assertionReason ?? parseMcqBody(rawBody);
      const candidateOptions = skipMcq
        ? []
        : parsedMcq?.options?.length && parsedMcq.options.length >= 2
          ? parsedMcq.options
          : extractMcqOptionsByLabelBoundaries(rawBody);
      const options = detectedInternalChoice
        ? undefined
        : mcqBoundaryOptionsAreReliable(candidateOptions, rawBody)
          ? candidateOptions
          : undefined;
      const questionType = options
        ? 'mcq'
        : hasOrBranches
          ? (item.questionType && item.questionType !== 'mcq'
              ? item.questionType
              : rawBody.length > 280
                ? 'long_answer'
                : 'short_answer')
          : (item.questionType ?? this.inferQuestionType(rawBody));
      const stem = options
        ? assertionReason?.stem?.trim() ||
          parsedMcq?.stem?.trim() ||
          stripMcqOptionsFromPrompt(rawBody, options)
        : rawBody;
      const numberedBody = stripLeadingQuestionNumber(stem, originalQuestionNumber);

      // Never persist LaTeX the teacher UI cannot render; repair, else flag it.
      const gated = gateQuestionLatex(numberedBody, options);
      const body = stripFigDisplayTokens(gated.body);
      const gatedOptions = gated.options?.length
        ? gated.options.map((option) => ({
            ...option,
            text: stripFigDisplayTokens(option.text),
          }))
        : undefined;
      if (gated.issues.length) {
        this.logger.warn(
          `Question ${originalQuestionNumber} has unrenderable LaTeX: ${gated.issues.join('; ')}`,
        );
      }

      const orBranches = Array.isArray(item.orBranches)
        ? item.orBranches
            .map((branch, branchIndex) => ({
              label: branch.label?.trim() || (branchIndex === 0 ? 'A' : 'B'),
              text: stripFigDisplayTokens(branch.text?.trim() ?? ''),
            }))
            .filter((branch) => Boolean(branch.text))
        : [];

      return {
        id: randomUUID(),
        body,
        questionType,
        options: gatedOptions,
        questionNumber: item.questionNumber ?? originalQuestionNumber,
        originalQuestionNumber,
        passage: stripFigDisplayTokens(item.passage?.trim()) || undefined,
        orBranches: orBranches.length === 2 ? orBranches : undefined,
        extractionConfidence:
          typeof item.confidence === 'number'
            ? Math.min(1, Math.max(0, item.confidence))
            : undefined,
        validationIssues: mergeValidationIssues(item.validationIssues, gated.issues),
        needsDiagram: false,
        diagramText: undefined,
        diagramSvg: item.diagramSvg?.trim() || undefined,
        diagramImageUrls: Array.isArray(item.diagramImageUrls)
          ? item.diagramImageUrls.map((url) => url.trim()).filter(Boolean)
          : undefined,
        diagramVerifyStatus: item.diagramVerifyStatus ?? undefined,
        referenceImages: Array.isArray(item.referenceImages)
          ? item.referenceImages
              .map((image) => ({
                mimeType: image.mimeType?.trim() || 'image/png',
                dataBase64: image.dataBase64?.trim() || '',
                label: image.label?.trim() || null,
              }))
              .filter((image) => Boolean(image.dataBase64))
          : undefined,
        diagrams: Array.isArray(item.diagrams)
          ? item.diagrams
              .map((diagram) => ({
                label: diagram.label?.trim() || null,
                diagramText: (diagram.diagramText ?? '').trim(),
                diagramSvg: diagram.diagramSvg?.trim() || null,
                diagramImageUrl: diagram.diagramImageUrl?.trim() || null,
                diagramVerifyStatus: diagram.diagramVerifyStatus ?? 'skipped',
                assetId: diagram.assetId?.trim() || null,
                lowConfidence: Boolean(diagram.lowConfidence),
                imageBase64: diagram.imageBase64?.trim() || null,
                mimeType: diagram.mimeType?.trim() || null,
              }))
              .filter(
                (diagram) =>
                  Boolean(diagram.diagramImageUrl) ||
                  Boolean(diagram.imageBase64) ||
                  Boolean(diagram.diagramText),
              )
          : undefined,
      };
    });

    const kept = capByParentQuestionNumber(
      filterExamHeaderQuestions(mapped),
      MAX_QUESTION_PARENTS,
    );
    const parents = [...new Set(kept.map((q) => parentQuestionNumberOf(q)))];
    this.logger.log(`Extract parents: ${parents.join(',')}`);
    const shaped = shapeCaseStudyQuestions(kept);
    const restored = restoreDroppedParents(kept, shaped);
    const dropped = parents.filter(
      (p) => !shaped.some((q) => parentQuestionNumberOf(q) === p),
    );
    if (dropped.length) {
      this.logger.warn(
        `Case-study shaping dropped parents [${dropped.join(', ')}] — restored originals`,
      );
    }
    return restored;
  }

  private assertUploadFiles(files: Array<{ buffer: Buffer; mimeType: string; fileName: string }>): void {
    if (!files.length) {
      throw new Error('Upload file is required.');
    }
    if (files.length > MAX_UPLOAD_FILES) {
      throw new Error(`Too many files. Upload up to ${MAX_UPLOAD_FILES} images.`);
    }

    const pdfCount = files.filter((file) => this.isPdfUpload(file.mimeType, file.fileName)).length;
    if (pdfCount > 1) {
      throw new Error('Upload only one PDF. For multi-page worksheets, take a photo of each page instead.');
    }
    if (pdfCount === 1 && files.length > 1) {
      throw new Error('Upload either one PDF or multiple photos — not both.');
    }

    for (const file of files) {
      this.assertUploadFile(file.buffer, file.mimeType, file.fileName);
    }
  }

  private assertUploadFile(buffer: Buffer, mimeType: string, fileName: string): void {
    if (buffer.length > MAX_BYTES) {
      throw new Error(`File too large. Maximum size is ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`);
    }

    if (!IMAGE_MIMES.has(mimeType) && !this.isPdfUpload(mimeType, fileName)) {
      throw new Error('Unsupported file type. Upload a PDF or image (JPG, PNG, WEBP).');
    }
  }

  private isPdfUpload(mimeType: string, fileName: string): boolean {
    return mimeType === PDF_MIME || fileName.toLowerCase().endsWith('.pdf');
  }

  private correctorBaseUrl(): string {
    return (this.config.get<string>('corrector.url') ?? 'http://127.0.0.1:8030').replace(/\/$/, '');
  }

  private looksLikeCorrectorOffline(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    return /fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET|EHOSTUNREACH|network|Failed to fetch/i.test(
      `${error.name} ${error.message}`,
    );
  }

  private correctorOfflineMessage(error?: unknown): string {
    const detail = error instanceof Error && !this.looksLikeCorrectorOffline(error)
      ? error.message
      : '';
    return detail ? `${CORRECTOR_OFFLINE_MESSAGE} (${detail})` : CORRECTOR_OFFLINE_MESSAGE;
  }

  private mapTrustedLayoutV2Questions(
    setup: CorrectorQuestionSetupResult,
  ): ExtractedWorksheetQuestion[] {
    const mapped = setup.questions.map((item, index) => {
      const rawBody = (item.question ?? '').trim();
      const originalQuestionNumber =
        item.originalQuestionNumber ?? item.questionNumber ?? String(index + 1);
      const orBranches = Array.isArray(item.orBranches)
        ? item.orBranches
            .map((branch, branchIndex) => ({
              label: branch.label?.trim() || (branchIndex === 0 ? 'A' : 'B'),
              text: stripFigDisplayTokens(branch.text?.trim() ?? ''),
              subParts: Array.isArray(branch.subParts)
                ? branch.subParts.map((part) => part.trim()).filter(Boolean)
                : undefined,
            }))
            .filter((branch) => Boolean(branch.text))
        : [];
      const hasOrBranches = orBranches.length === 2;
      const incomingOptions =
        !hasOrBranches && Array.isArray(item.options)
          ? item.options
              .map((option) => ({
                key: (option.key ?? '').trim(),
                text: stripFigDisplayTokens(option.text?.trim() ?? ''),
              }))
              .filter((option) => Boolean(option.key) && Boolean(option.text))
          : [];
      const options = incomingOptions.length >= 2 ? incomingOptions : undefined;
      const numberedBody = stripLeadingQuestionNumber(rawBody, originalQuestionNumber);
      const gated = gateQuestionLatex(numberedBody, options);
      const body = stripFigDisplayTokens(gated.body);
      const gatedOptions = gated.options?.length
        ? gated.options.map((option) => ({
            ...option,
            text: stripFigDisplayTokens(option.text),
          }))
        : undefined;
      if (gated.issues.length) {
        this.logger.warn(
          `Question ${originalQuestionNumber} has unrenderable LaTeX: ${gated.issues.join('; ')}`,
        );
      }
      const subQuestions = Array.isArray(item.subQuestions)
        ? item.subQuestions
            .map((part) => ({
              body: stripFigDisplayTokens(part.body?.trim() ?? ''),
              questionNumber: part.questionNumber?.trim() || undefined,
              marks: typeof part.marks === 'number' ? part.marks : null,
            }))
            .filter((part) => Boolean(part.body))
        : undefined;
      const correctorType = (item.questionType ?? '').toLowerCase();
      const isCaseStudy = correctorType === 'case_study';
      const questionType = isCaseStudy
        ? 'case_study'
        : gatedOptions
          ? 'mcq'
          : hasOrBranches
            ? item.questionType && item.questionType !== 'mcq'
              ? item.questionType
              : rawBody.length > 280
                ? 'long_answer'
                : 'short_answer'
            : (item.questionType ?? this.inferQuestionType(rawBody));
      const extraIssues: string[] = [];
      if (isCaseStudy && gatedOptions?.length) {
        extraIssues.push(
          'Case-study options were embedded in sub-question text — verify',
        );
      }
      const effectiveBody =
        body ||
        (hasOrBranches ? serializeOrBranches(orBranches) : '') ||
        (subQuestions?.length
          ? subQuestions
              .map((part) =>
                part.questionNumber ? `(${part.questionNumber}) ${part.body}` : part.body,
              )
              .join('\n')
          : '');
      let finalBody = effectiveBody;
      let finalSubQuestions = subQuestions?.length ? subQuestions : undefined;
      let outputOrBranches = hasOrBranches
        ? orBranches.map((branch) => ({
            label: branch.label,
            text: branch.text,
            subParts: branch.subParts?.length ? branch.subParts : undefined,
          }))
        : undefined;
      let passage = stripFigDisplayTokens(item.passage?.trim()) || undefined;

      if (finalSubQuestions && questionType !== 'case_study') {
        const bodyNorm = normalizeExtractText(finalBody);
        const missing = finalSubQuestions.filter(
          (part) => part.body && !bodyNorm.includes(normalizeExtractText(part.body)),
        );
        if (missing.length) {
          const extraLines = missing.map((part) =>
            part.questionNumber ? `(${part.questionNumber}) ${part.body}` : part.body,
          );
          finalBody = [finalBody, ...extraLines].filter(Boolean).join('\n');
          if (outputOrBranches?.length === 2) {
            const last = outputOrBranches[1];
            const lastNorm = normalizeExtractText(last.text);
            const leftover = extraLines.filter(
              (line) => !lastNorm.includes(normalizeExtractText(line)),
            );
            if (leftover.length) {
              outputOrBranches = [
                outputOrBranches[0],
                { ...last, text: [last.text, ...leftover].filter(Boolean).join('\n') },
              ];
            }
          }
        }
        finalSubQuestions = undefined;
      }

      if (questionType === 'case_study' && hasOrBranches && finalSubQuestions?.length) {
        const romanLabels = ['i', 'ii', 'iii', 'iv', 'v', 'vi'];
        const nextRoman =
          romanLabels[finalSubQuestions.length] ?? String(finalSubQuestions.length + 1);
        finalSubQuestions = [
          ...finalSubQuestions,
          {
            body: serializeOrBranches(orBranches),
            questionNumber: `(${nextRoman})`,
            marks: null,
          },
        ];
        outputOrBranches = undefined;
      }

      if (
        questionType === 'case_study' &&
        finalBody &&
        passage &&
        !normalizeExtractText(passage).includes(normalizeExtractText(finalBody)) &&
        !/answer the following|based on/i.test(finalBody)
      ) {
        if (
          finalSubQuestions?.length &&
          bodyDuplicatesSubparts(finalBody, finalSubQuestions)
        ) {
          finalBody = '';
        } else {
          passage = `${finalBody}\n\n${passage}`;
          finalBody = '';
        }
      }

      return {
        id: randomUUID(),
        body: finalBody,
        questionType,
        options: isCaseStudy || hasOrBranches ? undefined : gatedOptions,
        marks: typeof item.marks === 'number' ? item.marks : undefined,
        questionNumber: item.questionNumber ?? originalQuestionNumber,
        originalQuestionNumber,
        passage,
        subQuestions: finalSubQuestions,
        orBranches: outputOrBranches,
        extractionConfidence:
          typeof item.confidence === 'number'
            ? Math.min(1, Math.max(0, item.confidence))
            : undefined,
        validationIssues: mergeValidationIssues(
          item.validationIssues,
          [...gated.issues, ...extraIssues],
        ),
        needsDiagram: false,
        diagramText: undefined,
        diagramSvg: item.diagramSvg?.trim() || undefined,
        diagramImageUrls: Array.isArray(item.diagramImageUrls)
          ? item.diagramImageUrls.map((url) => url.trim()).filter(Boolean)
          : undefined,
        diagramVerifyStatus: item.diagramVerifyStatus ?? undefined,
        referenceImages: Array.isArray(item.referenceImages)
          ? item.referenceImages
              .map((image) => ({
                mimeType: image.mimeType?.trim() || 'image/png',
                dataBase64: image.dataBase64?.trim() || '',
                label: image.label?.trim() || null,
              }))
              .filter((image) => Boolean(image.dataBase64))
          : undefined,
        diagrams: Array.isArray(item.diagrams)
          ? item.diagrams
              .map((diagram) => ({
                label: diagram.label?.trim() || null,
                diagramText: (diagram.diagramText ?? '').trim(),
                diagramSvg: diagram.diagramSvg?.trim() || null,
                diagramImageUrl: diagram.diagramImageUrl?.trim() || null,
                diagramVerifyStatus: diagram.diagramVerifyStatus ?? 'skipped',
                assetId: diagram.assetId?.trim() || null,
                lowConfidence: Boolean(diagram.lowConfidence),
                imageBase64: diagram.imageBase64?.trim() || null,
                mimeType: diagram.mimeType?.trim() || null,
              }))
              .filter(
                (diagram) =>
                  Boolean(diagram.diagramImageUrl) ||
                  Boolean(diagram.imageBase64) ||
                  Boolean(diagram.diagramText),
              )
          : undefined,
      };
    });
    const gradable = mapped.filter(
      (question) =>
        Boolean(question.orBranches?.length) ||
        Boolean(question.subQuestions?.length) ||
        Boolean(question.options?.length) ||
        Boolean(question.passage) ||
        !isExamHeaderPrompt(question.body),
    );
    return capByParentQuestionNumber(
      gradable.length ? gradable : mapped,
      MAX_QUESTION_PARENTS,
    );
  }

  private inferQuestionType(body: string): string {
    if (isMcqBody(body)) return 'mcq';
    if (body.length > 280) return 'long_answer';
    if (/\bpassage\b|based on the above|case study/i.test(body)) return 'case_study';
    return 'short_answer';
  }
}
