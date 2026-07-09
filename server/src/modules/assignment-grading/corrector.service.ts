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

  async markCandidate(input: {
    setup: CorrectorGradingSetup;
    candidateId: string;
    candidateName: string;
    files: Array<{ filename: string; buffer: Buffer; mimeType: string }>;
  }): Promise<CandidateMarkResult> {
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
      const text = await res.text();
      if (!res.ok) {
        throw new Error(parseCorrectorErrorBody(text || res.statusText));
      }

      const lines = text.trim().split('\n').filter(Boolean);
      for (const line of lines.reverse()) {
        const event = JSON.parse(line) as {
          type?: string;
          data?: CandidateMarkResult | { candidates?: CandidateMarkResult[] };
          message?: string;
        };
        if (event.type === 'candidate_result' && event.data && 'candidateId' in event.data) {
          return event.data as CandidateMarkResult;
        }
        if (event.type === 'batch_result' && event.data && 'candidates' in event.data) {
          const batch = event.data as { candidates?: CandidateMarkResult[] };
          if (batch.candidates?.[0]) return batch.candidates[0];
        }
        if (event.type === 'error') {
          throw new Error(event.message ?? 'Corrector failed');
        }
      }

      throw new Error('No candidate result from corrector');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Corrector mark-candidates failed: ${message}`);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
