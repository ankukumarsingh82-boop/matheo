/**
 * Hotfix: link legacy problems + load NCERT MMD practice only (no units/user re-seed).
 *   cd server && ALLOW_PROD_SEED=1 npx ts-node prisma/run-practice-seed.ts
 */
import { PrismaClient } from '@prisma/client';
import { backfillProblemLessons } from './lib/backfill-problem-lessons';
import { seedNcertPracticeFromMmd } from './seed-ncert-practice';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== '1') {
    console.error('Refusing in production. Set ALLOW_PROD_SEED=1');
    process.exit(1);
  }
  const heartbeat = setInterval(() => console.log(`[heartbeat] ${new Date().toISOString()}`), 30_000);
  try {
    await backfillProblemLessons(prisma);
    const result = await seedNcertPracticeFromMmd(prisma);
    console.log(`✅ PRACTICE_SEED_COMPLETE created=${result.created} updated=${result.updated}`);
  } finally {
    clearInterval(heartbeat);
  }
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => {
    await prisma.$disconnect();
  });
