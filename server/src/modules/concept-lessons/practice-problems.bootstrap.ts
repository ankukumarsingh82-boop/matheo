import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { backfillProblemLessons } from '../../../prisma/lib/backfill-problem-lessons';
import { seedNcertPracticeFromMmd, NCERT_MMD_SOURCE_PREFIX } from '../../../prisma/seed-ncert-practice';

/**
 * Background seed for chapter practice problems when the DB has few/no linked problems.
 *
 * Runs inside the backend Container App (same network as Postgres — no GitHub job wait).
 * Set AUTO_SEED_PRACTICE=1 to always re-run; otherwise seeds when < MIN_LINKED NCERT MMD rows exist.
 */
const MIN_LINKED = Number(process.env.PRACTICE_SEED_MIN_COUNT ?? 100);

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
    const linked = await this.prisma.problem.count({
      where: {
        source: { startsWith: NCERT_MMD_SOURCE_PREFIX },
        conceptLessonId: { not: null },
        steps: { some: { stepIndex: 1 } },
      },
    });

    if (!force && linked >= MIN_LINKED) {
      this.logger.log(`Practice problems OK (${linked} linked) — skip auto-seed`);
      return;
    }

    this.running = true;
    this.logger.log(
      `Starting practice-problems seed (linked=${linked}, force=${force})…`,
    );

    const heartbeat = setInterval(() => {
      this.logger.log('[practice-seed] still running…');
    }, 30_000);

    try {
      await backfillProblemLessons(this.prisma);
      const result = await seedNcertPracticeFromMmd(this.prisma);
      this.logger.log(
        `✅ PRACTICE_SEED_COMPLETE created=${result.created} skippedNoUnit=${result.skippedNoUnit}`,
      );
    } finally {
      clearInterval(heartbeat);
      this.running = false;
    }
  }
}
