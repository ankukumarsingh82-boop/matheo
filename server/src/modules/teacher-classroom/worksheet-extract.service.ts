import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { filterExamHeaderQuestions } from '../assignment-grading/grading-setup.mapper';
import { isMcqBody, parseMcqBody, stripLeadingQuestionNumber, extractMcqOptionsByLabelBoundaries, stripMcqOptionsFromPrompt, applyAssertionReasonOptions, mergeValidationIssues } from './mcq-body-parser';
import { gateQuestionLatex } from './latex-render-gate';
import type { ExtractedWorksheetQuestion } from './worksheet-section-builder';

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

/** Parent = leading digits of the board question number: "36(ii)" → "36". */
export function parentQuestionNumberOf(item: {
  originalQuestionNumber?: string;
  questionNumber?: string;
}): string {
  const raw = (item.originalQuestionNumber ?? item.questionNumber ?? '').trim();
  const match = raw.match(/^(\d+)/);
  return match ? match[1] : raw;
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
  orBranches?: Array<{ label?: string; text?: string }> | null;
  confidence?: number;
  validationIssues?: string[];
  questionType?: string;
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

  async extractQuestionsFromUpload(
    buffer: Buffer,
    mimeType: string,
    fileName: string,
  ): Promise<{ questions: ExtractedWorksheetQuestion[]; setup: CorrectorQuestionSetupResult }> {
    return this.extractQuestionsFromUploads([{ buffer, mimeType, fileName }]);
  }

  async extractQuestionsFromUploads(
    files: Array<{ buffer: Buffer; mimeType: string; fileName: string }>,
  ): Promise<{ questions: ExtractedWorksheetQuestion[]; setup: CorrectorQuestionSetupResult }> {
    if (!files.length) {
      throw new Error('Upload file is required.');
    }

    let setup: CorrectorQuestionSetupResult | null = null;
    for await (const line of this.streamExtractFromCorrectorFiles(files)) {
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
  ): AsyncGenerator<string> {
    yield* this.streamExtractFromCorrectorFiles([{ buffer, mimeType, fileName }]);
  }

  async *streamExtractFromCorrectorFiles(
    files: Array<{ buffer: Buffer; mimeType: string; fileName: string }>,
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
    const mapped = setup.questions.map((item, index) => {
      const rawBody = (item.question ?? '').trim();
      const originalQuestionNumber =
        item.originalQuestionNumber ?? item.questionNumber ?? String(index + 1);
      const assertionReason = applyAssertionReasonOptions(rawBody);
      const parsedMcq = assertionReason ?? parseMcqBody(rawBody);
      const boundaryOptions =
        parsedMcq?.options?.length && parsedMcq.options.length >= 2
          ? parsedMcq.options
          : extractMcqOptionsByLabelBoundaries(rawBody);
      const options = boundaryOptions.length >= 2 ? boundaryOptions : undefined;
      const questionType = options
        ? 'mcq'
        : (item.questionType ?? this.inferQuestionType(rawBody));
      const stem = assertionReason?.stem?.trim()
        ? assertionReason.stem
        : parsedMcq?.stem?.trim()
          ? parsedMcq.stem
          : options
            ? stripMcqOptionsFromPrompt(rawBody, options)
            : rawBody;
      const numberedBody = stripLeadingQuestionNumber(stem, originalQuestionNumber);

      // Never persist LaTeX the teacher UI cannot render; repair, else flag it.
      const gated = gateQuestionLatex(numberedBody, options);
      const body = gated.body;
      const gatedOptions = gated.options?.length ? gated.options : undefined;
      if (gated.issues.length) {
        this.logger.warn(
          `Question ${originalQuestionNumber} has unrenderable LaTeX: ${gated.issues.join('; ')}`,
        );
      }

      const orBranches = Array.isArray(item.orBranches)
        ? item.orBranches
            .map((branch, branchIndex) => ({
              label: branch.label?.trim() || (branchIndex === 0 ? 'A' : 'B'),
              text: branch.text?.trim() ?? '',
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
        passage: item.passage?.trim() || undefined,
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

    return capByParentQuestionNumber(filterExamHeaderQuestions(mapped), MAX_QUESTION_PARENTS);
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

  private inferQuestionType(body: string): string {
    if (isMcqBody(body)) return 'mcq';
    if (body.length > 280) return 'long_answer';
    if (/\bpassage\b|based on the above|case study/i.test(body)) return 'case_study';
    return 'short_answer';
  }
}
