import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parseCorrectorErrorBody } from './grading-error.util';
import type { CorrectorGradingSetup } from './grading-setup.mapper';

export const ASSIGNMENT_GRADING_QUEUE = 'assignment-grading';
export const GRADE_SUBMISSION_JOB = 'grade-submission';

export type GradeSubmissionPayload = {
  submissionId: string;
  assignmentId: string;
  studentId: string;
};

export type CorrectorStreamEvent = {
  type?: string;
  node?: string;
  stage?: string;
  message?: string;
  data?: unknown;
};

export type CandidateMarkResult = {
  candidateId: string;
  candidateName: string;
  totalAwarded: number;
  totalPossible: number;
  items: Array<{
    index: number;
    questionNumber: string;
    question: string;
    extracted: {
      studentWork?: string | null;
      studentAnswer?: string | null;
      hasStudentWork: boolean;
      extractionConfidence?: number | null;
    };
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

  async health(): Promise<unknown> {
    const res = await fetch(`${this.baseUrl()}/health`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      throw new Error(`Corrector health check failed (${res.status})`);
    }
    return res.json();
  }

  async markCandidate(
    input: {
      setup: CorrectorGradingSetup;
      candidateId: string;
      candidateName: string;
      files: Array<{ filename: string; buffer: Buffer; mimeType: string }>;
    },
    options?: { onEvent?: (event: CorrectorStreamEvent) => void | Promise<void> },
  ): Promise<CandidateMarkResult> {
    const form = new FormData();
    form.set('setup', JSON.stringify(input.setup));
    form.set('candidates', JSON.stringify([{ candidateId: input.candidateId, candidateName: input.candidateName }]));
    for (const file of input.files) {
      form.append(
        `answerSheet_${input.candidateId}`,
        new Blob([file.buffer], { type: file.mimeType }),
        file.filename,
      );
    }

    const timeoutMs = this.config.get<number>('corrector.timeoutMs') ?? 600_000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl()}/corrector/mark-candidates`, {
        method: 'POST',
        body: form,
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
          } else if (event.type === 'batch_result' && event.data && this.isBatchResult(event.data)) {
            result = event.data.candidates?.[0] ?? result;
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
        } else if (event.type === 'batch_result' && event.data && this.isBatchResult(event.data)) {
          result = event.data.candidates?.[0] ?? result;
        } else if (event.type === 'error') {
          throw new Error(event.message ?? 'Corrector failed');
        }
      }

      if (!result) throw new Error('No candidate result from corrector');
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Corrector mark-candidates failed: ${message}`);
      throw error;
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
