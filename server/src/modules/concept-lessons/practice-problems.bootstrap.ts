import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { backfillProblemLessons } from '../../../prisma/lib/backfill-problem-lessons';
import {
  countNcertPracticeSeedTargets,
  seedNcertPracticeFromMmd,
  NCERT_MMD_SOURCE_PREFIX,
} from '../../../prisma/seed-ncert-practice';

/**
 * Background seed for chapter practice problems when the DB has few/no linked problems.
 *
 * Runs inside the backend Container App (same network as Postgres — no GitHub job wait).
 * Set AUTO_SEED_PRACTICE=1 to always re-run; otherwise compares current linked rows
 * against the real extracted-problem target count for the chapter map.
 */
const MIN_LINKED_OVERRIDE = Number(process.env.PRACTICE_SEED_MIN_COUNT ?? 0);

@Injectable()
export class PracticeProblemsBootstrap implements OnModuleInit {
  private readonly logger = new Logger(PracticeProblemsBootstrap.name);
  private running = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    setImmediate(() => {
      this.maybeSeed().catch((err) => {
        this.logger.error(`Practice auto-seed failed: ${(err as Error).message}`);
      });
    });
  }

  private async maybeSeed(): Promise<void> {
    if (this.running) return;

    const force = process.env.AUTO_SEED_PRACTICE === '1';
    const [linked, targets, class12Linked, class12Targets] = await Promise.all([
      this.prisma.problem.count({
        where: {
          source: { startsWith: NCERT_MMD_SOURCE_PREFIX },
          conceptLessonId: { not: null },
          steps: { some: { stepIndex: 1 } },
        },
      }),
      countNcertPracticeSeedTargets(this.prisma),
      this.prisma.problem.count({
        where: {
          source: { startsWith: NCERT_MMD_SOURCE_PREFIX },
          conceptLesson: { ncertClass: 'CLASS_12' },
          steps: { some: { stepIndex: 1 } },
        },
      }),
      countNcertPracticeSeedTargets(this.prisma, { grades: [12] }),
    ]);
    const targetLinkedCount = MIN_LINKED_OVERRIDE > 0 ? MIN_LINKED_OVERRIDE : targets.expected;
    const targetClass12LinkedCount =
      MIN_LINKED_OVERRIDE > 0 ? Math.min(MIN_LINKED_OVERRIDE, class12Targets.expected || MIN_LINKED_OVERRIDE) : class12Targets.expected;
    const perChapterLabel = targets.perChapter === Number.MAX_SAFE_INTEGER ? 'all' : String(targets.perChapter);
    const class12PerChapterLabel =
      class12Targets.perChapter === Number.MAX_SAFE_INTEGER ? 'all' : String(class12Targets.perChapter);
    const needsGlobalSeed = targetLinkedCount > 0 && linked < targetLinkedCount;
    const needsClass12Seed = targetClass12LinkedCount > 0 && class12Linked < targetClass12LinkedCount;

    if (!force && targetLinkedCount <= 0 && targetClass12LinkedCount <= 0) {
      this.logger.log(
        `Practice seed skipped: expected target count is 0 (raw=${targets.totalRaw}, lessons=${targets.lessonCount}, perChapter=${perChapterLabel})`,
      );
      return;
    }

    if (!force && !needsGlobalSeed && !needsClass12Seed) {
      this.logger.log(
        `Practice problems OK (${linked}/${targetLinkedCount} linked overall, class12=${class12Linked}/${targetClass12LinkedCount}, perChapter=${perChapterLabel}) — skip auto-seed`,
      );
      return;
    }

    this.running = true;
    const seedGrades = !needsGlobalSeed && needsClass12Seed ? [12] : undefined;
    const seedScopeLabel = seedGrades ? `grades=${seedGrades.join(',')}` : 'grades=all';
    this.logger.log(
      `Starting practice-problems seed (linked=${linked}, target=${targetLinkedCount}, class12=${class12Linked}/${targetClass12LinkedCount}, raw=${targets.totalRaw}, lessons=${targets.lessonCount}, perChapter=${perChapterLabel}, class12PerChapter=${class12PerChapterLabel}, ${seedScopeLabel}, force=${force})…`,
    );

    const heartbeat = setInterval(() => {
      this.logger.log('[practice-seed] still running…');
    }, 30_000);

    try {
      await backfillProblemLessons(this.prisma);
      const result = await seedNcertPracticeFromMmd(
        this.prisma,
        seedGrades ? { grades: seedGrades } : undefined,
      );
      this.logger.log(
        `✅ PRACTICE_SEED_COMPLETE created=${result.created} updated=${result.updated} skippedNoUnit=${result.skippedNoUnit}`,
      );
    } finally {
      clearInterval(heartbeat);
      this.running = false;
    }
  }
}
