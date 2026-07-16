import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { filterExamHeaderQuestions } from '../assignment-grading/grading-setup.mapper';
import { isMcqBody, parseMcqBody, stripLeadingQuestionNumber } from './mcq-body-parser';
import type { ExtractedWorksheetQuestion } from './worksheet-section-builder';

const MAX_BYTES = 12 * 1024 * 1024;
const MAX_QUESTIONS = 40;

const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const PDF_MIME = 'application/pdf';

export type CorrectorExtractedQuestion = {
  questionNumber?: string;
  originalQuestionNumber?: string;
  questionLabel?: string;
  question?: string;
  passage?: string | null;
  confidence?: number;
  validationIssues?: string[];
  questionType?: string;
  diagramText?: string | null;
  diagramSvg?: string | null;
  diagramVerifyStatus?: 'matched' | 'failed' | 'skipped' | null;
  diagrams?: Array<{
    label?: string | null;
    diagramText?: string;
    diagramSvg?: string | null;
    diagramVerifyStatus?: 'matched' | 'failed' | 'skipped' | null;
  }> | null;
};

export type CorrectorQuestionSetupResult = {
  questions: CorrectorExtractedQuestion[];
  questionPaperOcr: { text: string; confidence?: number | null };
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
    this.assertUploadFile(buffer, mimeType, fileName);

    let setup: CorrectorQuestionSetupResult | null = null;
    for await (const line of this.streamExtractFromCorrector(buffer, mimeType, fileName)) {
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
    this.assertUploadFile(buffer, mimeType, fileName);

    const form = new FormData();
    form.append(
      'questionPaper',
      new Blob([buffer], { type: mimeType }),
      fileName || 'upload',
    );
    form.set('stream', 'true');

    const timeoutMs = this.config.get<number>('corrector.timeoutMs') ?? 600_000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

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
          if (line.trim()) yield `${line.trim()}\n`;
        }
      }

      pending += decoder.decode();
      if (pending.trim()) yield `${pending.trim()}\n`;
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? 'Question extraction timed out. Try a smaller file or retry.'
          : error instanceof Error
            ? error.message
            : 'Question extraction failed.';
      this.logger.warn(`Corrector stream failed for ${fileName}: ${message}`);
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
      const parsedMcq = parseMcqBody(rawBody);
      const options = parsedMcq?.options;
      const questionType = parsedMcq
        ? 'mcq'
        : (item.questionType ?? this.inferQuestionType(rawBody));
      const stem = parsedMcq?.stem ?? rawBody;
      const body = stripLeadingQuestionNumber(stem, originalQuestionNumber);

      return {
        id: randomUUID(),
        body,
        questionType,
        options: options?.length ? options : undefined,
        questionNumber: item.questionNumber ?? originalQuestionNumber,
        originalQuestionNumber,
        passage: item.passage?.trim() || undefined,
        extractionConfidence:
          typeof item.confidence === 'number'
            ? Math.min(1, Math.max(0, item.confidence))
            : undefined,
        validationIssues: item.validationIssues?.length ? [...item.validationIssues] : undefined,
        diagramText: item.diagramText?.trim() || undefined,
        diagramSvg: item.diagramSvg?.trim() || undefined,
        diagramVerifyStatus: item.diagramVerifyStatus ?? undefined,
        diagrams: Array.isArray(item.diagrams)
          ? item.diagrams
              .map((diagram) => ({
                label: diagram.label?.trim() || null,
                diagramText: (diagram.diagramText ?? '').trim(),
                diagramSvg: diagram.diagramSvg?.trim() || null,
                diagramVerifyStatus: diagram.diagramVerifyStatus ?? 'skipped',
              }))
              .filter((diagram) => diagram.diagramText.length > 0)
          : undefined,
      };
    });

    return filterExamHeaderQuestions(mapped).slice(0, MAX_QUESTIONS);
  }

  private assertUploadFile(buffer: Buffer, mimeType: string, fileName: string): void {
    if (buffer.length > MAX_BYTES) {
      throw new Error(`File too large. Maximum size is ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`);
    }

    const isPdf = mimeType === PDF_MIME || fileName.toLowerCase().endsWith('.pdf');
    if (!IMAGE_MIMES.has(mimeType) && !isPdf) {
      throw new Error('Unsupported file type. Upload a PDF or image (JPG, PNG, WEBP).');
    }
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
