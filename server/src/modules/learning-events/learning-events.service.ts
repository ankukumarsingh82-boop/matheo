import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MEMORY_SCHEMA_VERSIONS } from '../../common/constants/memory-schema.constants';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { versionedPayload } from '../memory/memory-payload.util';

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
    const payload = input.payload ?? {};
    const hasVersion = typeof payload.schemaVersion === 'string';
    const stamped = hasVersion
      ? payload
      : versionedPayload('learningEventPayload', payload);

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
        payloadSchemaVersion: MEMORY_SCHEMA_VERSIONS.learningEventPayload,
        payload: stamped as Prisma.InputJsonValue,
        eventTime: input.eventTime ?? new Date(),
      },
    });
  }

  async emitMany(inputs: EmitLearningEventInput[]) {
    if (!inputs.length) return [];
    return this.prisma.$transaction(
      inputs.map((input) => {
        const payload = input.payload ?? {};
        const hasVersion = typeof payload.schemaVersion === 'string';
        const stamped = hasVersion
          ? payload
          : versionedPayload('learningEventPayload', payload);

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
            payloadSchemaVersion: MEMORY_SCHEMA_VERSIONS.learningEventPayload,
            payload: stamped as Prisma.InputJsonValue,
            eventTime: input.eventTime ?? new Date(),
          },
        });
      }),
    );
  }
}
