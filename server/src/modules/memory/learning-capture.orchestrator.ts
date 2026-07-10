import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { EvidenceService, WriteConceptEvidenceInput } from '../evidence/evidence.service';
import { LearningEventsService } from '../learning-events/learning-events.service';
import { StudentMemoryChunkService } from './student-memory-chunk.service';

export type CaptureSource =
  | 'homework'
  | 'corrector'
  | 'attempt'
  | 'assessment'
  | 'doubt'
  | 'tutor'
  | 'diagnostic'
  | 'solve'
  | 'study_session'
  | 'mock_exam';

export interface StructuredCapture {
  evidence?: WriteConceptEvidenceInput | WriteConceptEvidenceInput[];
  embedding?: {
    content: string;
    chunkType: string;
    conceptId?: string | null;
  };
  preference?: {
    key: string;
    value: string;
    source?: string;
  };
}

export interface CaptureStudentLearningEventInput {
  userId: string;
  source: CaptureSource;
  eventType: string;
  entityType?: string | null;
  entityId?: string | null;
  conceptId?: string | null;
  tenantId?: string | null;
  sessionId?: string | null;
  deviceType?: string | null;
  rawPayload: Record<string, unknown>;
  structured?: StructuredCapture;
  idempotencyKey?: string;
}

/**
 * Single production entry point for student learning capture.
 * L0 events are always written; L2 evidence / L3 embeddings are optional side effects.
 */
@Injectable()
export class LearningCaptureOrchestrator {
  private readonly logger = new Logger(LearningCaptureOrchestrator.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: LearningEventsService,
    private readonly evidence: EvidenceService,
    private readonly memoryChunks: StudentMemoryChunkService,
  ) {}

  async captureStudentLearningEvent(input: CaptureStudentLearningEventInput) {
    if (input.idempotencyKey) {
      const existing = await this.findByIdempotencyKey(input);
      if (existing) return { event: existing, deduplicated: true };
    }

    const event = await this.events.emit({
      userId: input.userId,
      eventType: input.eventType,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      conceptId: input.conceptId ?? null,
      tenantId: input.tenantId ?? null,
      sessionId: input.sessionId ?? null,
      deviceType: input.deviceType ?? null,
      payload: {
        source: input.source,
        idempotencyKey: input.idempotencyKey ?? null,
        ...input.rawPayload,
      },
    });

    const structured = input.structured;
    if (structured?.evidence) {
      const rows = Array.isArray(structured.evidence) ? structured.evidence : [structured.evidence];
      for (const row of rows) {
        await this.evidence.write({
          ...row,
          sourceEventId: row.sourceEventId ?? event.id,
        });
      }
    }

    if (structured?.preference) {
      await this.prisma.studentPreference.upsert({
        where: {
          userId_preferenceKey: {
            userId: input.userId,
            preferenceKey: structured.preference.key,
          },
        },
        update: {
          preferenceValue: structured.preference.value,
          source: structured.preference.source ?? input.source,
        },
        create: {
          userId: input.userId,
          preferenceKey: structured.preference.key,
          preferenceValue: structured.preference.value,
          source: structured.preference.source ?? input.source,
        },
      });
    }

    if (structured?.embedding?.content?.trim()) {
      await this.memoryChunks
        .insertWithEmbedding({
          userId: input.userId,
          content: structured.embedding.content,
          chunkType: structured.embedding.chunkType,
          sourceEventId: event.id,
          conceptId: structured.embedding.conceptId ?? input.conceptId ?? null,
        })
        .catch((err) => {
          this.logger.warn(`Embedding capture skipped: ${(err as Error).message}`);
        });
    }

    return { event, deduplicated: false };
  }

  private async findByIdempotencyKey(input: CaptureStudentLearningEventInput) {
    const candidates = await this.prisma.learningEvent.findMany({
      where: {
        userId: input.userId,
        eventType: input.eventType,
        entityType: input.entityType ?? undefined,
        entityId: input.entityId ?? undefined,
      },
      orderBy: { createdAt: 'desc' },
      take: 3,
    });
    return candidates.find(
      (row) =>
        (row.payload as Record<string, unknown>)?.idempotencyKey === input.idempotencyKey,
    );
  }
}
