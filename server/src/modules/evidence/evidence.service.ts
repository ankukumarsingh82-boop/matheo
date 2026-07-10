import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MEMORY_SCHEMA_VERSIONS } from '../../common/constants/memory-schema.constants';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { versionedMetadata } from '../memory/memory-payload.util';

export type EvidenceSignal = 'supports_mastery' | 'supports_weakness' | 'neutral';

export interface WriteConceptEvidenceInput {
  userId: string;
  conceptId: string;
  evidenceType: string;
  signal: EvidenceSignal;
  summary: string;
  weight?: number;
  sourceEventId?: string | null;
  sourceEntityType?: string | null;
  sourceEntityId?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class EvidenceService {
  constructor(private readonly prisma: PrismaService) {}

  async write(input: WriteConceptEvidenceInput) {
    const metadata = input.metadata
      ? typeof input.metadata.schemaVersion === 'string'
        ? input.metadata
        : versionedMetadata('conceptEvidenceMetadata', input.metadata)
      : undefined;

    return this.prisma.conceptEvidence.create({
      data: {
        userId: input.userId,
        conceptId: input.conceptId,
        evidenceType: input.evidenceType,
        signal: input.signal,
        summary: input.summary,
        weight: input.weight ?? 1,
        sourceEventId: input.sourceEventId ?? null,
        sourceEntityType: input.sourceEntityType ?? null,
        sourceEntityId: input.sourceEntityId ?? null,
        metadataSchemaVersion: MEMORY_SCHEMA_VERSIONS.conceptEvidenceMetadata,
        metadata: metadata as Prisma.InputJsonValue | undefined,
      },
    });
  }

  async writeForConcepts(
    userId: string,
    conceptIds: string[],
    base: Omit<WriteConceptEvidenceInput, 'userId' | 'conceptId'>,
  ) {
    const unique = [...new Set(conceptIds.filter(Boolean))];
    if (!unique.length) return [];
    return this.prisma.$transaction(
      unique.map((conceptId) => {
        const metadata = base.metadata
          ? typeof base.metadata.schemaVersion === 'string'
            ? base.metadata
            : versionedMetadata('conceptEvidenceMetadata', base.metadata)
          : undefined;

        return this.prisma.conceptEvidence.create({
          data: {
            userId,
            conceptId,
            evidenceType: base.evidenceType,
            signal: base.signal,
            summary: base.summary,
            weight: base.weight ?? 1,
            sourceEventId: base.sourceEventId ?? null,
            sourceEntityType: base.sourceEntityType ?? null,
            sourceEntityId: base.sourceEntityId ?? null,
            metadataSchemaVersion: MEMORY_SCHEMA_VERSIONS.conceptEvidenceMetadata,
            metadata: metadata as Prisma.InputJsonValue | undefined,
          },
        });
      }),
    );
  }

  async listForConcept(userId: string, conceptCode: string, limit = 50) {
    const concept = await this.prisma.concept.findUnique({
      where: { code: conceptCode },
      select: { id: true, code: true, name: true },
    });
    if (!concept) return { concept: null, evidence: [] };

    const evidence = await this.prisma.conceptEvidence.findMany({
      where: { userId, conceptId: concept.id },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return { concept, evidence };
  }

  inferSignal(isCorrect: boolean, lostMarks?: boolean, conceptual?: boolean): EvidenceSignal {
    if (isCorrect && !lostMarks && !conceptual) return 'supports_mastery';
    if (!isCorrect || lostMarks || conceptual) return 'supports_weakness';
    return 'neutral';
  }
}
