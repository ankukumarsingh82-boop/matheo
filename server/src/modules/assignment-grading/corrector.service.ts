import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  isRetryableCorrectorTransportError,
  parseCorrectorErrorBody,
  runWithRetries,
} from './grading-error.util';
import {
  optionalSetupFields,
  toExtractSetupQuestions,
  toMarkingSetup,
  toOcrSetupQuestions,
  type CorrectorGradingSetup,
  type ModelSolution,
} from './grading-setup.mapper';

export const ASSIGNMENT_GRADING_QUEUE = 'assignment-grading';
export const GRADE_SUBMISSION_JOB = 'grade-submission';
export const SOLVE_ASSIGNMENT_JOB = 'solve-assignment';
export const DESCRIBE_ASSIGNMENT_DIAGRAMS_JOB = 'describe-assignment-diagrams';

export type GradeSubmissionPayload = {
  submissionId: string;
  assignmentId: string;
  studentId: string;
};

export type SolveAssignmentPayload = {
  assignmentId: string;
};

export type DescribeAssignmentDiagramsPayload = {
  assignmentId: string;
};

export type CorrectorStreamEvent = {
  type?: string;
  node?: string;
  stage?: string;
  message?: string;
  data?: unknown;
};

export type ExtractionTelemetry = {
  extractionPath?: string;
  sliceCoverage?: number;
  groundingFailures?: number;
};

export type QuestionMappingItem = {
  questionNumber: string;
  matchedBy?: string | null;
  extractionConfidence?: number | null;
  hasStudentWork?: boolean;
  noAttempt?: boolean;
  studentWork?: string | null;
  studentAnswer?: string | null;
  ocrSliceText?: string | null;
};

export type CandidateMarkResult = {
  candidateId: string;
  candidateName: string;
  totalAwarded: number;
  totalPossible: number;
  /** Extract-stage debug telemetry, surfaced in gradingSummary for diagnosis. */
  extractionTelemetry?: ExtractionTelemetry;
  /** Full-sheet raw OCR captured before extract/mark (HITL). */
  rawAnswerSheetOcr?: string;
  ocrRawText?: string;
  ocrLatex?: string;
  ocrStems?: unknown[];
  /** HITL: cleaned OCR / slicer / extract intermediates (admin only). */
  cleanedAnswerSheetOcr?: string;
  slices?: Record<string, string>;
  sliceHints?: string;
  extractedAnswers?: unknown[];
  questionMapping?: QuestionMappingItem[];
  items: Array<{
    index: number;
    questionNumber: string;
    question: string;
    extracted: {
      studentWork?: string | null;
      studentAnswer?: string | null;
      hasStudentWork: boolean;
      extractionConfidence?: number | null;
      /** How the mapper paired this question: number|label|variant|offset|content|parent|slice|none */
      matchedBy?: string | null;
    };
    /** Fully rendered marking prompt for HITL review — never store on teacher-facing marking. */
    renderedPrompt?: string | null;
    marking: {
      awardedMarks: number;
      totalMarks: number;
      finalAnswerCorrect?: boolean | null;
      overallFeedback: string;
      markingRationale: string;
      strengths?: string[];
      conceptualWeaknesses?: Array<{
        area: string;
        description: string;
        severity: 'minor' | 'moderate' | 'major';
        evidence?: string;
        remediation?: string;
      }>;
      improvementFocus?: string;
      stepResults?: Array<{
        stepId: string;
        order: number;
        criterion: string;
        maxMarks: number;
        awardedMarks: number;
        status: 'AWARDED' | 'PARTIAL' | 'DEDUCTED' | 'NOT_ATTEMPTED';
        evidenceQuote?: string;
        reason?: string;
        isSatisfied?: boolean;
      }>;
      satisfiedSteps?: string[];
      missingSteps?: string[];
      evidence?: {
        process?: {
          stepCount?: number | null;
          missingSteps?: string[];
          stepSequenceCorrect?: boolean | null;
          isComplete?: boolean | null;
          hasStudentWork?: boolean | null;
        };
        dimensions?: Array<{
          dimension: string;
          value: string;
          confidence?: number | null;
          evidence?: string | null;
          score?: number | null;
        }>;
        misconceptions?: Array<{
          errorCode?: string | null;
          area?: string | null;
          description?: string | null;
          severity?: 'minor' | 'moderate' | 'major' | string | null;
          evidence?: string | null;
        }>;
        cognitive?: {
          bloomLevel?: string | null;
          conceptualUnderstanding?: string | null;
          proceduralUnderstanding?: string | null;
          strategyUsed?: string | null;
          errorRecovery?: string | null;
        };
        presentation?: {
          neatnessScore?: number | null;
          notationCorrect?: boolean | null;
          stepSeparation?: string | null;
          overallPresentationScore?: number | null;
          confidence?: number | null;
        };
        confidences?: {
          ocr?: number | null;
          llm?: number | null;
          overall?: number | null;
        };
        provenance?: {
          extractedBy?: string | null;
          extractionModelVersion?: string | null;
          promptVersion?: string | null;
        };
      } | null;
    };
  }>;
};

@Injectable()
export class CorrectorService {
  private readonly logger = new Logger(CorrectorService.name);

  constructor(private readonly config: ConfigService) {}

  private baseUrl(): string {
    return (this.config.get<string>('corrector.url') ?? 'http://127.0.0.1:8030').replace(/\/$/, '');
  }

  private stageTimeoutMs(): number {
    const configured = this.config.get<number>('corrector.timeoutMs') ?? 600_000;
    // Default stage cap must cover batched extract (4× LLM) + OCR under Azure lag.
    const stageCap = this.config.get<number>('corrector.stageTimeoutMs') ?? 600_000;
    return Math.min(configured, stageCap);
  }

  private ocrStageTimeoutMs(): number {
    const configured = this.config.get<number>('corrector.timeoutMs') ?? 600_000;
    const ocrCap = this.config.get<number>('corrector.ocrStageTimeoutMs') ?? 480_000;
    return Math.min(configured, ocrCap, this.stageTimeoutMs());
  }

  private solveTimeoutMs(): number {
    return this.config.get<number>('corrector.solveTimeoutMs') ?? 720_000;
  }

  async health(): Promise<unknown> {
    const res = await fetch(`${this.baseUrl()}/health`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      throw new Error(`Corrector health check failed (${res.status})`);
    }
    return res.json();
  }

  async *streamExtractQuestions(
    file: { buffer: Buffer; mimeType: string; filename: string },
    subject?: string,
  ): AsyncGenerator<string> {
    const form = new FormData();
    form.append(
      'questionPaper',
      new Blob([file.buffer], { type: file.mimeType }),
      file.filename || 'question-paper',
    );
    form.set('stream', 'true');
    form.set('subject', subject?.trim() || 'math');

    const timeoutMs = this.config.get<number>('corrector.timeoutMs') ?? 600_000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    timeout.unref?.();

    try {
      const res = await fetch(`${this.baseUrl()}/corrector/extract-questions`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text();
        yield `${JSON.stringify({ type: 'error', message: parseCorrectorErrorBody(text || res.statusText) })}\n`;
        return;
      }

      if (!res.body) {
        yield `${JSON.stringify({ type: 'error', message: 'Corrector returned an empty stream.' })}\n`;
        return;
      }

      yield* this.pipeNdjsonBody(res.body);
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? 'Question extraction timed out. Try a smaller file or retry.'
          : error instanceof Error
            ? error.message
            : 'Question extraction failed.';
      this.logger.warn(`Corrector extract stream failed: ${message}`);
      yield `${JSON.stringify({ type: 'error', message })}\n`;
    } finally {
      clearTimeout(timeout);
    }
  }

  async *streamMarkCandidatesBatch(input: {
    setup: CorrectorGradingSetup;
    candidates: Array<{
      candidateId: string;
      candidateName: string;
      files: Array<{ filename: string; buffer: Buffer; mimeType: string }>;
    }>;
  }): AsyncGenerator<string> {
    const form = new FormData();
    form.set('setup', JSON.stringify(input.setup));
    form.set(
      'candidates',
      JSON.stringify(
        input.candidates.map((candidate) => ({
          candidateId: candidate.candidateId,
          candidateName: candidate.candidateName,
        })),
      ),
    );

    for (const candidate of input.candidates) {
      for (const file of candidate.files) {
        form.append(
          `answerSheet_${candidate.candidateId}`,
          new Blob([file.buffer], { type: file.mimeType }),
          file.filename,
        );
      }
    }

    const timeoutMs = this.config.get<number>('corrector.timeoutMs') ?? 600_000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    timeout.unref?.();

    try {
      const res = await fetch(`${this.baseUrl()}/corrector/mark-candidates`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text();
        yield `${JSON.stringify({ type: 'error', message: parseCorrectorErrorBody(text || res.statusText) })}\n`;
        return;
      }

      if (!res.body) {
        yield `${JSON.stringify({ type: 'error', message: 'Corrector returned an empty stream.' })}\n`;
        return;
      }

      yield* this.pipeNdjsonBody(res.body);
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? 'Marking timed out. Try fewer candidates or smaller images.'
          : error instanceof Error
            ? error.message
            : 'Marking failed.';
      this.logger.warn(`Corrector mark-candidates stream failed: ${message}`);
      yield `${JSON.stringify({ type: 'error', message })}\n`;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async *pipeNdjsonBody(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
    const reader = body.getReader();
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
  }

  async markCandidate(
    input: {
      setup: CorrectorGradingSetup;
      candidateId: string;
      candidateName: string;
      files: Array<{ filename: string; buffer: Buffer; mimeType: string }>;
      /** Optional UI MCQ selections; preferred over OCR for those questions when applied. */
      uiMcqAnswers?: Array<{ position: number; selectedKey: string; questionNumber?: string }> | null;
    },
    options?: {
      onEvent?: (event: CorrectorStreamEvent) => void | Promise<void>;
      onOcrCaptured?: (ocr: {
        text: string;
        rawText?: string;
        latex?: string;
        stems?: unknown[];
      }) => void | Promise<void>;
      onExtractCaptured?: (payload: {
        cleanedOcr?: string;
        slices: Record<string, string>;
        sliceHints?: string;
        items: unknown[];
        telemetry?: ExtractionTelemetry;
      }) => void | Promise<void>;
      onMappingCaptured?: (mapping: QuestionMappingItem[]) => void | Promise<void>;
    },
  ): Promise<CandidateMarkResult> {
    await options?.onEvent?.({
      type: 'stage',
      node: 'ocr_answer_sheet',
      stage: `OCR answer sheet for ${input.candidateName}…`,
    });

    const ocrStartedAt = Date.now();
    let sawStreamHeartbeat = false;
    const ocrHeartbeat = setInterval(() => {
      if (sawStreamHeartbeat) return;
      const elapsedS = Math.max(1, Math.round((Date.now() - ocrStartedAt) / 1000));
      void options?.onEvent?.({
        type: 'heartbeat',
        node: 'ocr_answer_sheet',
        stage: `Reading your answer sheet (OCR)… ${elapsedS}s`,
      });
    }, 8_000);
    let ocr: {
      text: string;
      rawText?: string;
      latex?: string;
      stems?: unknown[];
    };
    try {
      ocr = await this.postHomeworkOcr(input.files, input.setup, async (event) => {
        if (event.type === 'heartbeat' || event.type === 'stage') {
          sawStreamHeartbeat = event.type === 'heartbeat';
          await options?.onEvent?.(event);
        }
      });
    } finally {
      clearInterval(ocrHeartbeat);
    }
    await options?.onOcrCaptured?.(ocr);

    await options?.onEvent?.({
      type: 'stage',
      node: 'extract_answers',
      stage: `Splitting answers for ${input.candidateName}…`,
    });

    const extracted = await this.postHomeworkExtract(input.setup, ocr.text);
    await options?.onExtractCaptured?.({
      cleanedOcr: extracted.cleanedOcr,
      slices: extracted.slices,
      sliceHints: extracted.sliceHints,
      items: extracted.items,
      telemetry: extracted.telemetry,
    });

    await options?.onEvent?.({
      type: 'stage',
      node: 'map_answers',
      stage: `Mapping questions to answers for ${input.candidateName}…`,
    });

    let questionMapping: QuestionMappingItem[] | undefined;
    const result = await this.streamHomeworkMark(
      {
        setup: input.setup,
        candidateId: input.candidateId,
        candidateName: input.candidateName,
        items: extracted.items,
        slices: extracted.slices,
      },
      {
        ...options,
        onEvent: async (event) => {
          if (event.type === 'mapping' && Array.isArray(event.data)) {
            questionMapping = event.data as QuestionMappingItem[];
            await options?.onMappingCaptured?.(questionMapping);
          }
          await options?.onEvent?.(event);
        },
      },
    );
    return {
      ...result,
      extractionTelemetry: extracted.telemetry,
      rawAnswerSheetOcr: ocr.text,
      ocrRawText: ocr.rawText,
      ocrLatex: ocr.latex,
      ocrStems: ocr.stems,
      cleanedAnswerSheetOcr: extracted.cleanedOcr,
      slices: extracted.slices,
      sliceHints: extracted.sliceHints,
      extractedAnswers: extracted.items,
      questionMapping,
    };
  }

  /** Solve every question in the setup once (per assignment, not per student). */
  async solveQuestions(setup: CorrectorGradingSetup): Promise<ModelSolution[]> {
    const payload = await this.postJson<{ items?: ModelSolution[]; error?: string }>(
      '/corrector/homework/solve',
      JSON.stringify({ setup }),
      { contentType: 'application/json', timeoutMs: this.solveTimeoutMs() },
    );
    if (payload.error) {
      throw new Error(parseCorrectorErrorBody(payload.error));
    }
    return payload.items ?? [];
  }

  /** Publish-time figure captions for grading/admin (not shown to teachers/students). */
  async describeDiagrams(input: {
    images: Array<{
      mimeType: string;
      dataBase64: string;
      label?: string | null;
      questionText?: string | null;
    }>;
    maxRetries?: number;
    subject?: string | null;
  }): Promise<{
    items: Array<{
      label?: string | null;
      diagramText: string;
      confidence?: number | null;
      attempts?: number;
      status: string;
    }>;
    combinedText: string;
  }> {
    return this.postJson('/corrector/diagram/describe', JSON.stringify({
      images: input.images,
      maxRetries: input.maxRetries ?? 2,
      ...(input.subject ? { subject: input.subject } : {}),
    }), {
      contentType: 'application/json',
      timeoutMs: this.stageTimeoutMs(),
    });
  }

  private buildHomeworkOcrForm(
    files: Array<{ filename: string; buffer: Buffer; mimeType: string }>,
    setup: CorrectorGradingSetup,
  ): FormData {
    const form = new FormData();
    for (const file of files) {
      form.append(
        'answerSheet',
        new Blob([file.buffer], { type: file.mimeType }),
        file.filename,
      );
    }
    // Stems only — strip solutions and paper-figure captions so OCR never
    // treats a printed-figure description as student-page ink.
    const ocrSetup = {
      questions: toOcrSetupQuestions(setup.questions ?? []),
      marks: setup.marks ?? [],
      ...optionalSetupFields(setup),
    };
    form.append('setup', JSON.stringify(ocrSetup));
    form.append('stream', 'true');
    return form;
  }

  private isNdjsonResponse(res: Response): boolean {
    const contentType = res.headers?.get?.('content-type') ?? '';
    return contentType.includes('ndjson');
  }

  private async readHomeworkOcrStream(
    body: ReadableStream<Uint8Array>,
    onEvent?: (event: CorrectorStreamEvent) => void | Promise<void>,
  ): Promise<{ text: string; rawText: string; latex: string; stems: unknown[] }> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result: { text: string; rawText?: string; latex?: string; stems?: unknown[] } | null = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line) as CorrectorStreamEvent & {
          data?: { text?: string; rawText?: string; latex?: string; stems?: unknown[] };
        };
        await onEvent?.(event);
        if (event.type === 'ocr_result' && event.data && typeof event.data.text === 'string') {
          result = {
            text: event.data.text,
            rawText: event.data.rawText,
            latex: event.data.latex,
            stems: event.data.stems,
          };
        } else if (event.type === 'error') {
          throw new Error(event.message ?? 'OCR returned no text');
        }
      }
    }

    if (buffer.trim()) {
      const event = JSON.parse(buffer) as CorrectorStreamEvent & {
        data?: { text?: string; rawText?: string; latex?: string; stems?: unknown[] };
      };
      await onEvent?.(event);
      if (event.type === 'ocr_result' && event.data && typeof event.data.text === 'string') {
        result = {
          text: event.data.text,
          rawText: event.data.rawText,
          latex: event.data.latex,
          stems: event.data.stems,
        };
      } else if (event.type === 'error') {
        throw new Error(event.message ?? 'OCR returned no text');
      }
    }

    if (!result?.text?.trim()) {
      throw new Error('OCR returned no text');
    }
    return {
      text: result.text,
      rawText: result.rawText?.trim() ? result.rawText : result.text,
      latex: result.latex ?? '',
      stems: Array.isArray(result.stems) ? result.stems : [],
    };
  }

  private async postHomeworkOcr(
    files: Array<{ filename: string; buffer: Buffer; mimeType: string }>,
    setup: CorrectorGradingSetup,
    onEvent?: (event: CorrectorStreamEvent) => void | Promise<void>,
  ): Promise<{ text: string; rawText: string; latex: string; stems: unknown[] }> {
    const delaysMs =
      this.config.get<number[]>('corrector.ocrRetryDelaysMs') ?? [5_000, 20_000, 45_000];
    const payload = await runWithRetries(
      async () => {
        const timeoutMs = this.ocrStageTimeoutMs();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        timeout.unref?.();
        try {
          const res = await fetch(`${this.baseUrl()}/corrector/homework/ocr`, {
            method: 'POST',
            body: this.buildHomeworkOcrForm(files, setup),
            signal: controller.signal,
          });

          if (this.isNdjsonResponse(res) && res.body) {
            if (!res.ok) {
              const text = await res.text();
              throw new Error(parseCorrectorErrorBody(text || res.statusText));
            }
            return this.readHomeworkOcrStream(res.body, onEvent);
          }

          const text = await res.text();
          let jsonPayload: {
            text?: string;
            rawText?: string;
            latex?: string;
            stems?: unknown[];
            error?: string;
          };
          try {
            jsonPayload = JSON.parse(text) as {
              text?: string;
              rawText?: string;
              latex?: string;
              stems?: unknown[];
              error?: string;
            };
          } catch {
            throw new Error(parseCorrectorErrorBody(text || res.statusText));
          }
          if (!res.ok) {
            throw new Error(parseCorrectorErrorBody(jsonPayload.error ?? text));
          }
          return jsonPayload;
        } finally {
          clearTimeout(timeout);
        }
      },
      {
        delaysMs,
        isRetryable: (message) => {
          const retry = isRetryableCorrectorTransportError(message);
          if (retry) {
            this.logger.warn(`Homework OCR transport error; retrying: ${message}`);
          }
          return retry;
        },
      },
    );
    if (!payload.text?.trim()) {
      const message =
        'error' in payload && typeof payload.error === 'string' && payload.error
          ? payload.error
          : 'OCR returned no text';
      throw new Error(message);
    }
    return {
      text: payload.text,
      rawText: payload.rawText?.trim() ? payload.rawText : payload.text,
      latex: payload.latex ?? '',
      stems: Array.isArray(payload.stems) ? payload.stems : [],
    };
  }

  private async postHomeworkExtract(
    setup: CorrectorGradingSetup,
    ocrText: string,
  ): Promise<{
    items: unknown[];
    slices: Record<string, string>;
    telemetry?: ExtractionTelemetry;
    cleanedOcr?: string;
    sliceHints?: string;
  }> {
    // Pairing-only payload — never ship base64 diagram refs / solutions to extract.
    // Large multimodal setups have OOMed Nest while waiting on this stage.
    const extractSetup = {
      questions: toExtractSetupQuestions(setup.questions ?? []),
      marks: setup.marks ?? [],
      ...optionalSetupFields(setup),
    };
    const payload = await this.postJson<{
      items?: unknown[];
      slices?: Record<string, string>;
      telemetry?: ExtractionTelemetry;
      cleanedOcr?: string;
      sliceHints?: string;
      error?: string;
    }>(
      '/corrector/homework/extract',
      JSON.stringify({ setup: extractSetup, ocrText }),
      { contentType: 'application/json' },
    );
    if (!payload.items?.length) {
      throw new Error(payload.error ?? 'Answer extraction returned no items');
    }
    return {
      items: payload.items,
      slices: payload.slices ?? {},
      telemetry: payload.telemetry,
      cleanedOcr: typeof payload.cleanedOcr === 'string' ? payload.cleanedOcr : undefined,
      sliceHints: typeof payload.sliceHints === 'string' ? payload.sliceHints : undefined,
    };
  }

  private async streamHomeworkMark(
    input: {
      setup: CorrectorGradingSetup;
      candidateId: string;
      candidateName: string;
      items: unknown[];
      slices: Record<string, string>;
    },
    options?: { onEvent?: (event: CorrectorStreamEvent) => void | Promise<void> },
  ): Promise<CandidateMarkResult> {
    const timeoutMs = this.stageTimeoutMs();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    timeout.unref?.();

    try {
      const res = await fetch(`${this.baseUrl()}/corrector/homework/mark`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          setup: toMarkingSetup(input.setup),
          candidateId: input.candidateId,
          candidateName: input.candidateName,
          items: input.items,
          slices: input.slices,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(parseCorrectorErrorBody(text || res.statusText));
      }

      if (!res.body) {
        const text = await res.text();
        return this.extractCandidateResult(text);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let result: CandidateMarkResult | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as CorrectorStreamEvent;
          await options?.onEvent?.(event);

          if (event.type === 'candidate_result' && event.data && this.isCandidateResult(event.data)) {
            result = event.data;
          } else if (event.type === 'error') {
            throw new Error(event.message ?? 'Corrector failed');
          }
        }
      }

      if (buffer.trim()) {
        const event = JSON.parse(buffer) as CorrectorStreamEvent;
        await options?.onEvent?.(event);
        if (event.type === 'candidate_result' && event.data && this.isCandidateResult(event.data)) {
          result = event.data;
        } else if (event.type === 'error') {
          throw new Error(event.message ?? 'Corrector failed');
        }
      }

      if (!result) throw new Error('No candidate result from corrector');
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Corrector homework/mark failed: ${message}`);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async postJson<T>(
    path: string,
    body: string | FormData,
    opts?: { contentType?: string; isMultipart?: boolean; timeoutMs?: number },
  ): Promise<T> {
    const timeoutMs = opts?.timeoutMs ?? this.stageTimeoutMs();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    timeout.unref?.();

    try {
      const headers: Record<string, string> = {};
      if (!opts?.isMultipart && opts?.contentType) {
        headers['Content-Type'] = opts.contentType;
      }

      const res = await fetch(`${this.baseUrl()}${path}`, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });

      const text = await res.text();
      let payload: T;
      try {
        payload = JSON.parse(text) as T;
      } catch {
        throw new Error(parseCorrectorErrorBody(text || res.statusText));
      }

      if (!res.ok) {
        const errorBody = payload as { error?: string };
        throw new Error(parseCorrectorErrorBody(errorBody.error ?? text));
      }

      return payload;
    } finally {
      clearTimeout(timeout);
    }
  }

  private extractCandidateResult(text: string): CandidateMarkResult {
    const lines = text.trim().split('\n').filter(Boolean);
    for (const line of lines.reverse()) {
      const event = JSON.parse(line) as CorrectorStreamEvent;
      if (event.type === 'candidate_result' && event.data && this.isCandidateResult(event.data)) {
        return event.data;
      }
      if (event.type === 'batch_result' && event.data && this.isBatchResult(event.data)) {
        const batch = event.data.candidates?.[0];
        if (batch) return batch;
      }
      if (event.type === 'error') {
        throw new Error(event.message ?? 'Corrector failed');
      }
    }
    throw new Error('No candidate result from corrector');
  }

  private isCandidateResult(data: unknown): data is CandidateMarkResult {
    return Boolean(data && typeof data === 'object' && 'candidateId' in data && 'items' in data);
  }

  private isBatchResult(data: unknown): data is { candidates?: CandidateMarkResult[] } {
    return Boolean(data && typeof data === 'object' && 'candidates' in data);
  }
}
