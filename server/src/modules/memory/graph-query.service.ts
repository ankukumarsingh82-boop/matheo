import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

@Injectable()
export class GraphQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async missingPrerequisites(userId: string, weakConceptCode: string, limit = 5) {
    const weak = await this.prisma.concept.findUnique({
      where: { code: weakConceptCode },
      select: { id: true, code: true, name: true, prerequisiteConceptIds: true },
    });
    if (!weak) return [];

    const mastered = await this.prisma.masteryTrajectory.findMany({
      where: { userId, masteryScore: { gte: 80 } },
      select: { conceptId: true },
    });
    const masteredIds = new Set(mastered.map((row) => row.conceptId));

    const prereqIds = weak.prerequisiteConceptIds.filter((id) => id && !masteredIds.has(id));
    if (!prereqIds.length) return [];

    const concepts = await this.prisma.concept.findMany({
      where: { id: { in: prereqIds } },
      select: { id: true, code: true, name: true },
      take: limit,
    });

    const weakTrajectory = await this.prisma.masteryTrajectory.findUnique({
      where: { userId_conceptId: { userId, conceptId: weak.id } },
      select: { masteryScore: true },
    });

    return concepts.map((concept) => ({
      conceptCode: concept.code,
      conceptName: concept.name,
      weakConceptCode: weak.code,
      weakScore: weakTrajectory?.masteryScore ?? null,
    }));
  }

  async syncConceptRelationshipsFromPrerequisites() {
    const concepts = await this.prisma.concept.findMany({
      select: { id: true, prerequisiteConceptIds: true },
    });
    let upserts = 0;
    for (const concept of concepts) {
      for (const prereqId of concept.prerequisiteConceptIds) {
        if (!prereqId) continue;
        await this.prisma.conceptRelationship.upsert({
          where: {
            fromConceptId_toConceptId_relationshipType: {
              fromConceptId: prereqId,
              toConceptId: concept.id,
              relationshipType: 'PREREQUISITE_OF',
            },
          },
          update: {},
          create: {
            fromConceptId: prereqId,
            toConceptId: concept.id,
            relationshipType: 'PREREQUISITE_OF',
          },
        });
        upserts += 1;
      }
    }
    return { upserts };
  }
}
