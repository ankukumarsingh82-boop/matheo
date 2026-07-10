import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SessionContext } from '@prisma/client';
import { versionedPayload } from './memory-payload.util';
import {
  ATTEMPT_OBSERVATION_SCHEMA,
  attemptEvidenceSignal,
  buildAttemptEvidenceSummary,
} from './memory-capture.util';
import { LearningCaptureOrchestrator } from './learning-capture.orchestrator';
import type { EvidenceSignal } from '../evidence/evidence.service';

export type CapturedAttempt = {
  id: string;
  userId: string;
  problemId: string;
  tenantId?: string | null;
  context: SessionContext;
  isCorrect: boolean;
  durationSec: number;
  hintUsed?: boolean;
  confidence?: number | null;
  errorCodes?: string[];
  isRetry?: boolean;
  conceptIds?: string[];
  conceptTags?: string[];
  difficultyLevel?: number;
  performanceRatio?: number | null;
  extractionConfidence?: number | null;
  observationPayload?: Record<string, unknown> | null;
  assignmentSubmissionId?: string | null;
  worksheetQuestionId?: string | null;
  deviceType?: string | null;
};

@Injectable()
export class AttemptCaptureService {
  constructor(
    private readonly orchestrator: LearningCaptureOrchestrator,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Universal post-attempt capture: L0 event + L2 evidence (except HOMEWORK — homework capture owns evidence).
   */
  async captureCompleted(attempt: CapturedAttempt, options?: { skipEvidence?: boolean }) {
    const performanceRatio =
      typeof attempt.performanceRatio === 'number'
        ? attempt.performanceRatio
        : attempt.isCorrect
          ? 1
          : 0;

    const skipEvidence = options?.skipEvidence === true || attempt.context === SessionContext.HOMEWORK;

    const evidenceRows =
      skipEvidence || !attempt.conceptIds?.length
        ? undefined
        : attempt.conceptIds.map((conceptId) => ({
            userId: attempt.userId,
            conceptId,
            evidenceType: 'attempt',
            signal: attemptEvidenceSignal(attempt.isCorrect, performanceRatio) as EvidenceSignal,
            summary: buildAttemptEvidenceSummary({
              isCorrect: attempt.isCorrect,
              performanceRatio,
              context: attempt.context,
            }),
            sourceEntityType: 'attempt',
            sourceEntityId: attempt.id,
            metadata: versionedPayload('conceptEvidenceMetadata', {
              performanceRatio,
              extractionConfidence: attempt.extractionConfidence ?? null,
              errorCodes: attempt.errorCodes ?? [],
              context: attempt.context,
            }),
          }));

    await this.orchestrator.captureStudentLearningEvent({
      userId: attempt.userId,
      source: attempt.context === SessionContext.HOMEWORK ? 'homework' : 'attempt',
      eventType: 'attempt.completed',
      entityType: 'attempt',
      entityId: attempt.id,
      tenantId: attempt.tenantId ?? null,
      conceptId: attempt.conceptIds?.[0] ?? null,
      deviceType: attempt.deviceType ?? null,
      idempotencyKey: `attempt:${attempt.id}`,
      rawPayload: versionedPayload('learningEventPayload', {
        problemId: attempt.problemId,
        isCorrect: attempt.isCorrect,
        durationSec: attempt.durationSec,
        hintUsed: attempt.hintUsed === true,
        confidence: attempt.confidence ?? null,
        errorCodes: attempt.errorCodes ?? [],
        isRetry: attempt.isRetry === true,
        conceptTags: attempt.conceptTags ?? [],
        difficultyLevel: attempt.difficultyLevel ?? null,
        performanceRatio,
        extractionConfidence: attempt.extractionConfidence ?? null,
        observationSchemaVersion: ATTEMPT_OBSERVATION_SCHEMA,
        assignmentSubmissionId: attempt.assignmentSubmissionId ?? null,
        worksheetQuestionId: attempt.worksheetQuestionId ?? null,
      }),
      structured: evidenceRows ? { evidence: evidenceRows } : undefined,
    });

    this.events.emit('attempt.completed', {
      ...attempt,
      performanceRatio,
    });
  }
}
