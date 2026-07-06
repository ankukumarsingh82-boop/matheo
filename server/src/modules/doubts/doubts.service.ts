import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { LearningEventsService } from '../learning-events/learning-events.service';
import { EvidenceService } from '../evidence/evidence.service';
import { EmbeddingProvider } from '../../infrastructure/ai/providers/embedding.provider';

@Injectable()
export class DoubtsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: LearningEventsService,
    private readonly evidence: EvidenceService,
    private readonly embedding: EmbeddingProvider,
  ) {}

  async createThread(input: {
    userId: string;
    question: string;
    conceptId?: string | null;
    doubtType?: string;
    language?: string;
    urgency?: string;
  }) {
    const thread = await this.prisma.doubtThread.create({
      data: {
        userId: input.userId,
        conceptId: input.conceptId ?? null,
        doubtType: input.doubtType ?? 'conceptual',
        language: input.language ?? 'en',
        urgency: input.urgency ?? null,
      },
    });

    await this.prisma.doubtMessage.create({
      data: {
        threadId: thread.id,
        role: 'student',
        content: input.question,
      },
    });

    await this.events.emit({
      userId: input.userId,
      eventType: 'doubt.asked',
      entityType: 'doubt_thread',
      entityId: thread.id,
      conceptId: input.conceptId ?? null,
      payload: { doubtType: input.doubtType ?? 'conceptual', language: input.language ?? 'en' },
    });

    return thread;
  }

  async addFollowUp(threadId: string, userId: string, content: string, role: 'student' | 'tutor' = 'student') {
    const thread = await this.prisma.doubtThread.findFirst({
      where: { id: threadId, userId },
    });
    if (!thread) throw new Error('Doubt thread not found');

    const message = await this.prisma.doubtMessage.create({
      data: { threadId, role, content },
    });

    if (role === 'student') {
      await this.events.emit({
        userId,
        eventType: 'doubt.follow_up',
        entityType: 'doubt_thread',
        entityId: threadId,
        conceptId: thread.conceptId,
        payload: { messageId: message.id },
      });
    }

    return message;
  }

  async resolveThread(threadId: string, userId: string) {
    const thread = await this.prisma.doubtThread.update({
      where: { id: threadId },
      data: { resolved: true },
    });

    const messages = await this.prisma.doubtMessage.findMany({
      where: { threadId },
      orderBy: { createdAt: 'asc' },
    });

    const combined = messages.map((row) => `${row.role}: ${row.content}`).join('\n');
    if (combined.length > 30) {
      try {
        const vector = await this.embedding.embed(combined.slice(0, 4000));
        if (vector.length) {
          await this.prisma.$executeRawUnsafe(
            `INSERT INTO doubt_memory_chunks (user_id, thread_id, concept_id, content, chunk_type, embedding, source_event_id)
             VALUES ($1, $2, $3, $4, $5, $6::vector, NULL)`,
            userId,
            threadId,
            thread.conceptId,
            combined.slice(0, 4000),
            'doubt',
            `[${vector.join(',')}]`,
          );
        }
      } catch {
        // embedding optional
      }
    }

    if (thread.conceptId) {
      await this.evidence.write({
        userId,
        conceptId: thread.conceptId,
        evidenceType: 'doubt',
        signal: 'neutral',
        summary: `Doubt thread resolved: ${messages[0]?.content.slice(0, 120) ?? ''}`,
        sourceEntityType: 'doubt_thread',
        sourceEntityId: threadId,
      });
    }

    return thread;
  }

  async listThreads(userId: string) {
    return this.prisma.doubtThread.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      include: {
        messages: { orderBy: { createdAt: 'asc' }, take: 3 },
        concept: { select: { code: true, name: true } },
      },
      take: 50,
    });
  }
}
