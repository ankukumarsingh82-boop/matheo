import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { NCERT_CHAPTERS } from '../../common/curriculum/ncert-chapters';
import { GradeLevel } from '@prisma/client';

/**
 * Concept 시드 부트스트랩.
 *
 *   NCERT 79 챕터 (ncert-chapters.ts) → Concept 1:1 매핑.
 *   Concept.code = chapterCode (예: "C11-CH01-SETS").
 *   prerequisiteConceptIds = chapter 의 prerequisiteCodes 를 그대로 사용.
 *
 * 정책:
 *   - upsert by code → 신규 챕터 자동 반영.
 *   - Concept count 가 NCERT 와 일치하면 chapter upsert 스킵 (cold-start DB 폭주 방지).
 *   - ProblemConcept 는 link 가 없는 Problem 만 대상으로 채움.
 *   - FORCE_CONCEPT_SYNC=1 이면 전체 재동기화.
 */
@Injectable()
export class ConceptsBootstrap implements OnModuleInit {
  private readonly logger = new Logger(ConceptsBootstrap.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    setImmediate(() => {
      this.sync().catch((err) => {
        this.logger.error(`Concept sync failed: ${(err as Error).message}`);
      });
    });
  }

  private async sync(): Promise<void> {
    const force = process.env.FORCE_CONCEPT_SYNC === '1';
    const conceptCount = await this.prisma.concept.count({
      where: { code: { in: NCERT_CHAPTERS.map((ch) => ch.chapterCode) } },
    });
    const conceptsInSync = conceptCount >= NCERT_CHAPTERS.length;

    if (!force && conceptsInSync) {
      this.logger.log(
        `Concepts already in sync (${conceptCount}/${NCERT_CHAPTERS.length}) — skipping chapter upserts. Set FORCE_CONCEPT_SYNC=1 to force.`,
      );
    } else {
      let upserted = 0;
      for (const ch of NCERT_CHAPTERS) {
        const lesson = await this.prisma.conceptLesson.findUnique({
          where: { chapterCode: ch.chapterCode },
          select: { unitId: true },
        });

        await this.prisma.concept.upsert({
          where: { code: ch.chapterCode },
          update: {
            name: ch.titleEn,
            subject: 'math',
            gradeLevel: ncertToGrade(ch.ncertClass),
            prerequisiteConceptIds: ch.prerequisites ?? [],
            unitId: lesson?.unitId ?? null,
          },
          create: {
            code: ch.chapterCode,
            name: ch.titleEn,
            subject: 'math',
            gradeLevel: ncertToGrade(ch.ncertClass),
            prerequisiteConceptIds: ch.prerequisites ?? [],
            relatedConceptIds: [],
            unitId: lesson?.unitId ?? null,
          },
        });
        upserted++;
      }
      this.logger.log(`Concepts synced: ${upserted}/${NCERT_CHAPTERS.length}`);
    }

    await this.linkUnlinkedProblems();
  }

  /** Link only problems that have zero ProblemConcept rows (cheap cold-start path). */
  private async linkUnlinkedProblems(): Promise<void> {
    const concepts = await this.prisma.concept.findMany({
      where: { unitId: { not: null } },
      select: { id: true, unitId: true },
    });
    const conceptsByUnit = new Map<string, string[]>();
    for (const c of concepts) {
      if (!c.unitId) continue;
      const arr = conceptsByUnit.get(c.unitId) ?? [];
      arr.push(c.id);
      conceptsByUnit.set(c.unitId, arr);
    }

    let linked = 0;
    for (const [unitId, conceptIds] of conceptsByUnit.entries()) {
      const unlinkedProblems = await this.prisma.problem.findMany({
        where: {
          unitId,
          concepts: { none: {} },
        },
        select: { id: true },
      });
      if (unlinkedProblems.length === 0) continue;

      for (const problem of unlinkedProblems) {
        for (const cid of conceptIds) {
          await this.prisma.problemConcept.upsert({
            where: { problemId_conceptId: { problemId: problem.id, conceptId: cid } },
            update: {},
            create: { problemId: problem.id, conceptId: cid, weight: 1.0 / conceptIds.length },
          });
          linked++;
        }
      }
    }

    if (linked === 0) {
      this.logger.log('ProblemConcept links: no unlinked problems — skip');
    } else {
      this.logger.log(`ProblemConcept links upserted for unlinked problems: ${linked}`);
    }
  }
}

function ncertToGrade(nc: string): GradeLevel {
  switch (nc) {
    case 'CLASS_7':  return GradeLevel.CLASS_7;
    case 'CLASS_8':  return GradeLevel.CLASS_8;
    case 'CLASS_9':  return GradeLevel.CLASS_9;
    case 'CLASS_10': return GradeLevel.CLASS_10;
    case 'CLASS_11': return GradeLevel.CLASS_11;
    case 'CLASS_12': return GradeLevel.CLASS_12;
    default: return GradeLevel.CLASS_12;
  }
}
