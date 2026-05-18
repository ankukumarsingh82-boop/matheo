/* CLI: npx ts-node prisma/backfill-problem-lesson.ts */
import { PrismaClient } from '@prisma/client';
import { backfillProblemLessons } from './lib/backfill-problem-lessons';

const prisma = new PrismaClient();

backfillProblemLessons(prisma, { verbose: true })
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
