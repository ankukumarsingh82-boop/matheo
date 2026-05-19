/**
 * Deterministic NCERT practice problems from pre-extracted MMD JSON (no LLM).
 * Creates Problem + 3-step MC per chapter, linked via conceptLessonId.
 *
 * Skipped when SKIP_NCERT_PRACTICE=1 or JSON dir is missing.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { createNcertMmdProblem, type MmdProblem } from './lib/ncert-practice-builder';

const GRADES = [7, 8, 9, 10, 11, 12] as const;
export const NCERT_MMD_SOURCE_PREFIX = 'NCERT MMD';

const DEFAULT_PER_CHAPTER = 8;
const DEFAULT_CONCURRENCY = 4;

type LessonRow = {
  id: string;
  ncertClass: string;
  chapterNumber: number;
  titleEn: string;
  unitId: string | null;
  subUnitId: string | null;
};

type SeedTask = {
  lesson: LessonRow;
  item: MmdProblem;
  sameClassTitles: string[];
};

async function runPool<T>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length || 1) }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

type GradeFile = {
  problems?: MmdProblem[];
};

function mmdDir(): string {
  return (
    process.env.NCERT_MMD_DIR ??
    path.resolve(__dirname, '..', '..', 'scripts/ncert-pdf-extract/output/from_mmd')
  );
}

function loadGradeProblems(grade: number): MmdProblem[] {
  const filePath = path.join(mmdDir(), `grade-${grade}.problems.json`);
  if (!fs.existsSync(filePath)) {
    console.warn(`  · skip grade ${grade}: missing ${filePath}`);
    return [];
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as GradeFile;
  return parsed.problems ?? [];
}

export async function seedNcertPracticeFromMmd(
  prisma: PrismaClient,
  opts?: { perChapter?: number },
): Promise<{ created: number; skippedNoUnit: number; skippedNoRaw: number }> {
  if (process.env.SKIP_NCERT_PRACTICE === '1') {
    console.log('⏭️  SKIP_NCERT_PRACTICE=1 — skipping NCERT MMD practice seed');
    return { created: 0, skippedNoUnit: 0, skippedNoRaw: 0 };
  }

  const dir = mmdDir();
  if (!fs.existsSync(dir)) {
    console.warn(`⏭️  NCERT MMD dir not found (${dir}) — skipping practice seed`);
    return { created: 0, skippedNoUnit: 0, skippedNoRaw: 0 };
  }

  const perChapter = opts?.perChapter ?? Number(process.env.NCERT_PER_CHAPTER ?? DEFAULT_PER_CHAPTER);
  console.log(`📐 Seeding NCERT MMD practice (${perChapter}/chapter) from ${dir}...`);

  // Batch delete — one big deleteMany with cascades can hang on Azure Postgres.
  let wiped = 0;
  for (;;) {
    const batch = await prisma.problem.findMany({
      where: { source: { startsWith: NCERT_MMD_SOURCE_PREFIX } },
      select: { id: true },
      take: 100,
    });
    if (batch.length === 0) break;
    await prisma.problem.deleteMany({ where: { id: { in: batch.map((b) => b.id) } } } });
    wiped += batch.length;
    if (wiped % 200 === 0) console.log(`  · wipe progress: ${wiped}…`);
  }
  console.log(`  · cleared ${wiped} prior ${NCERT_MMD_SOURCE_PREFIX} problems`);

  const allRaw: MmdProblem[] = [];
  for (const g of GRADES) allRaw.push(...loadGradeProblems(g));
  console.log(`  · loaded ${allRaw.length} extracted problems`);

  const byKey = new Map<string, MmdProblem[]>();
  for (const r of allRaw) {
    const k = `${r.ncertClass}__${r.chapterNumber}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(r);
  }

  const lessons = await prisma.conceptLesson.findMany({
    select: {
      id: true,
      ncertClass: true,
      chapterNumber: true,
      titleEn: true,
      unitId: true,
      subUnitId: true,
    },
  });

  const titlesByClass = new Map<string, string[]>();
  for (const l of lessons) {
    if (!titlesByClass.has(l.ncertClass)) titlesByClass.set(l.ncertClass, []);
    titlesByClass.get(l.ncertClass)!.push(l.titleEn);
  }

  let created = 0;
  let skippedNoUnit = 0;
  let skippedNoRaw = 0;
  const tasks: SeedTask[] = [];

  for (const lesson of lessons) {
    const key = `${lesson.ncertClass}__${lesson.chapterNumber}`;
    const pool = byKey.get(key) ?? [];
    if (pool.length === 0) {
      skippedNoRaw++;
      continue;
    }
    if (!lesson.unitId) {
      skippedNoUnit++;
      continue;
    }

    const sameClassTitles = titlesByClass.get(lesson.ncertClass) ?? [];
    for (const item of pool.slice(0, perChapter)) {
      tasks.push({ lesson, item, sameClassTitles });
    }
  }

  const concurrency = Number(process.env.NCERT_SEED_CONCURRENCY ?? DEFAULT_CONCURRENCY);
  const started = Date.now();
  console.log(`  · inserting ${tasks.length} problems (concurrency=${concurrency})...`);

  await runPool(tasks, concurrency, async (task, index) => {
    const ok = await createNcertMmdProblem(prisma, task.lesson, task.item, task.sameClassTitles);
    if (ok) created++;
    else skippedNoUnit++;
    const done = index + 1;
    if (done % 50 === 0 || done === tasks.length) {
      const elapsed = Math.round((Date.now() - started) / 1000);
      console.log(`  · progress ${done}/${tasks.length} (${created} created, ${elapsed}s)`);
    }
  });

  const elapsed = Math.round((Date.now() - started) / 1000);
  console.log(
    `✅ NCERT MMD practice: ${created} problems in ${elapsed}s · ${skippedNoRaw} chapters without JSON · ${skippedNoUnit} skipped (no unitId)`,
  );
  return { created, skippedNoUnit, skippedNoRaw };
}
