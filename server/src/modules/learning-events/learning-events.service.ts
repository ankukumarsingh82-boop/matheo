import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export interface EmitLearningEventInput {
  userId: string;
  eventType: string;
  entityType?: string | null;
  entityId?: string | null;
  conceptId?: string | null;
  tenantId?: string | null;
  sessionId?: string | null;
  deviceType?: string | null;
  payload?: Record<string, unknown>;
  eventTime?: Date;
}

@Injectable()
export class LearningEventsService {
  constructor(private readonly prisma: PrismaService) {}

  async emit(input: EmitLearningEventInput) {
    return this.prisma.learningEvent.create({
      data: {
        userId: input.userId,
        tenantId: input.tenantId ?? null,
        eventType: input.eventType,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        conceptId: input.conceptId ?? null,
        sessionId: input.sessionId ?? null,
        deviceType: input.deviceType ?? null,
        payload: (input.payload ?? {}) as Prisma.InputJsonValue,
        eventTime: input.eventTime ?? new Date(),
      },
    });
  }

  async emitMany(inputs: EmitLearningEventInput[]) {
    if (!inputs.length) return [];
    return this.prisma.$transaction(
      inputs.map((input) =>
        this.prisma.learningEvent.create({
          data: {
            userId: input.userId,
            tenantId: input.tenantId ?? null,
            eventType: input.eventType,
            entityType: input.entityType ?? null,
            entityId: input.entityId ?? null,
            conceptId: input.conceptId ?? null,
            sessionId: input.sessionId ?? null,
            deviceType: input.deviceType ?? null,
            payload: (input.payload ?? {}) as Prisma.InputJsonValue,
            eventTime: input.eventTime ?? new Date(),
          },
        }),
      ),
    );
  }
}
