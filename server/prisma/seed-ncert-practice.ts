/**
 * Deterministic NCERT practice problems from pre-extracted MMD JSON (no LLM).
 * Creates Problem + 3-step MC per chapter, linked via conceptLessonId.
 *
 * Skipped when SKIP_NCERT_PRACTICE=1 or JSON dir is missing.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { NCERT_CHAPTERS } from '../src/common/curriculum/ncert-chapters';
import { createNcertMmdProblem, type MmdProblem } from './lib/ncert-practice-builder';

const GRADES = [7, 8, 9, 10, 11, 12] as const;
export const NCERT_MMD_SOURCE_PREFIX = 'NCERT MMD';
const DEFAULT_MMD_DIR = path.resolve(__dirname, '..', '..', 'scripts/ncert-pdf-extract/output/from_mmd');
const DEFAULT_OCR_DIR = path.resolve(__dirname, '..', '..', 'scripts/ncert-pdf-extract/output/from_ocr');
const DEFAULT_GRADE9_MMD_DIR = path.resolve(
  __dirname,
  '..',
  '..',
  'scripts/ncert-pdf-extract/output/from_mmd_llm',
);

// 0 = seed every extracted problem in the chapter.
const DEFAULT_PER_CHAPTER = 0;
const DEFAULT_CONCURRENCY = 4;
const CURRENT_CHAPTER_CODE_BY_SLOT = new Map<string, string>(
  NCERT_CHAPTERS.map((chapter) => [`${chapter.ncertClass}__${chapter.chapterNumber}`, chapter.chapterCode] as const),
);

type LessonRow = {
  id: string;
  chapterCode: string;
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

function problemFileCandidates(grade: number): string[] {
  const fileName = `grade-${grade}.problems.json`;
  if (process.env.NCERT_MMD_DIR) {
    return [path.join(process.env.NCERT_MMD_DIR, fileName)];
  }
  if (grade === 12) {
    return [
      path.join(DEFAULT_OCR_DIR, fileName),
      path.join(DEFAULT_MMD_DIR, fileName),
    ];
  }
  if (grade === 9) {
    return [
      path.join(DEFAULT_GRADE9_MMD_DIR, fileName),
      path.join(DEFAULT_MMD_DIR, fileName),
    ];
  }
  return [path.join(DEFAULT_MMD_DIR, fileName)];
}

function problemSourceLabel(): string {
  if (process.env.NCERT_MMD_DIR) return process.env.NCERT_MMD_DIR;
  return `${DEFAULT_MMD_DIR} (+ grade-9 from ${DEFAULT_GRADE9_MMD_DIR})`;
}

function loadGradeProblems(grade: number): MmdProblem[] {
  const filePath = problemFileCandidates(grade).find((candidate) => fs.existsSync(candidate));
  if (!filePath) {
    console.warn(`  · skip grade ${grade}: missing ${problemFileCandidates(grade).join(' | ')}`);
    return [];
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as GradeFile;
  return parsed.problems ?? [];
}

function normalizePerChapter(value: number | undefined | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return Number.MAX_SAFE_INTEGER;
  }
  return Math.max(1, Math.floor(value));
}

function perChapterLabel(value: number): string {
  return value === Number.MAX_SAFE_INTEGER ? 'all' : String(value);
}

function loadAllExtractedProblems(): MmdProblem[] {
  const allRaw: MmdProblem[] = [];
  for (const g of GRADES) allRaw.push(...loadGradeProblems(g));
  return allRaw;
}

function gradesToLoad(grades?: number[]): number[] {
  if (!grades || grades.length === 0) return [...GRADES];
  return [...new Set(grades.filter((grade) => GRADES.includes(grade as (typeof GRADES)[number])))];
}

function buildProblemPool(allRaw: MmdProblem[]) {
  const byKey = new Map<string, MmdProblem[]>();
  for (const problem of allRaw) {
    const key = `${problem.ncertClass}__${problem.chapterNumber}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(problem);
  }
  return byKey;
}

function dedupeLessons(lessons: LessonRow[]): LessonRow[] {
  const byKey = new Map<string, LessonRow[]>();
  for (const lesson of lessons) {
    const key = `${lesson.ncertClass}__${lesson.chapterNumber}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(lesson);
  }

  return Array.from(byKey.values())
    .map((group) =>
      [...group].sort((a, b) => {
        const preferred = CURRENT_CHAPTER_CODE_BY_SLOT.get(`${a.ncertClass}__${a.chapterNumber}`);
        const preferredA = a.chapterCode === preferred ? 1 : 0;
        const preferredB = b.chapterCode === preferred ? 1 : 0;
        if (preferredA !== preferredB) return preferredB - preferredA;

        const hasUnitA = a.unitId ? 1 : 0;
        const hasUnitB = b.unitId ? 1 : 0;
        if (hasUnitA !== hasUnitB) return hasUnitB - hasUnitA;

        return a.chapterCode.localeCompare(b.chapterCode);
      })[0],
    )
    .filter((lesson): lesson is LessonRow => !!lesson);
}

async function loadSeedLessons(prisma: PrismaClient): Promise<LessonRow[]> {
  const lessons = await prisma.conceptLesson.findMany({
    select: {
      id: true,
      chapterCode: true,
      ncertClass: true,
      chapterNumber: true,
      titleEn: true,
      unitId: true,
      subUnitId: true,
    },
  });
  return dedupeLessons(lessons);
}

export async function countNcertPracticeSeedTargets(
  prisma: PrismaClient,
  opts?: { perChapter?: number; grades?: number[] },
): Promise<{ expected: number; perChapter: number; totalRaw: number; lessonCount: number }> {
  const perChapter = normalizePerChapter(
    opts?.perChapter ?? Number(process.env.NCERT_PER_CHAPTER ?? DEFAULT_PER_CHAPTER),
  );
  const selectedGrades = gradesToLoad(opts?.grades);
  const allRaw = selectedGrades.flatMap((grade) => loadGradeProblems(grade));
  const byKey = buildProblemPool(allRaw);
  const lessons = (await loadSeedLessons(prisma)).filter((lesson) =>
    selectedGrades.includes(Number(String(lesson.ncertClass).replace('CLASS_', ''))),
  );

  let expected = 0;
  for (const lesson of lessons) {
    const pool = byKey.get(`${lesson.ncertClass}__${lesson.chapterNumber}`) ?? [];
    if (!pool.length || !lesson.unitId) continue;
    expected += Math.min(pool.length, perChapter);
  }

  return {
    expected,
    perChapter,
    totalRaw: allRaw.length,
    lessonCount: lessons.length,
  };
}

export async function seedNcertPracticeFromMmd(
  prisma: PrismaClient,
  opts?: { perChapter?: number; grades?: number[] },
): Promise<{ created: number; updated: number; skippedNoUnit: number; skippedNoRaw: number }> {
  if (process.env.SKIP_NCERT_PRACTICE === '1') {
    console.log('⏭️  SKIP_NCERT_PRACTICE=1 — skipping NCERT MMD practice seed');
    return { created: 0, updated: 0, skippedNoUnit: 0, skippedNoRaw: 0 };
  }

  const perChapter = normalizePerChapter(
    opts?.perChapter ?? Number(process.env.NCERT_PER_CHAPTER ?? DEFAULT_PER_CHAPTER),
  );
  const selectedGrades = gradesToLoad(opts?.grades);
  console.log(
    `📐 Seeding NCERT MMD practice (${perChapterLabel(perChapter)}/chapter) from ${problemSourceLabel()} for grades ${selectedGrades.join(', ')}...`,
  );

  const allRaw = selectedGrades.flatMap((grade) => loadGradeProblems(grade));
  if (allRaw.length === 0) {
    console.warn('⏭️  No extracted NCERT MMD problems found — skipping practice seed');
    return { created: 0, updated: 0, skippedNoUnit: 0, skippedNoRaw: 0 };
  }
  console.log(`  · loaded ${allRaw.length} extracted problems`);
  const existing = await prisma.problem.count({
    where: { source: { startsWith: NCERT_MMD_SOURCE_PREFIX } },
  });
  console.log(`  · preserving ${existing} existing ${NCERT_MMD_SOURCE_PREFIX} problems and filling gaps`);

  const byKey = buildProblemPool(allRaw);
  const lessons = (await loadSeedLessons(prisma)).filter((lesson) =>
    selectedGrades.includes(Number(String(lesson.ncertClass).replace('CLASS_', ''))),
  );

  const titlesByClass = new Map<string, string[]>();
  for (const l of lessons) {
    if (!titlesByClass.has(l.ncertClass)) titlesByClass.set(l.ncertClass, []);
    titlesByClass.get(l.ncertClass)!.push(l.titleEn);
  }

  let created = 0;
  let updated = 0;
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
    for (const item of pool.slice(0, perChapter === Number.MAX_SAFE_INTEGER ? pool.length : perChapter)) {
      tasks.push({ lesson, item, sameClassTitles });
    }
  }

  const concurrency = Number(process.env.NCERT_SEED_CONCURRENCY ?? DEFAULT_CONCURRENCY);
  const started = Date.now();
  console.log(`  · inserting ${tasks.length} problems (concurrency=${concurrency})...`);

  await runPool(tasks, concurrency, async (task, index) => {
    const result = await createNcertMmdProblem(prisma, task.lesson, task.item, task.sameClassTitles);
    if (result === 'created') created++;
    else if (result === 'updated') updated++;
    else skippedNoUnit++;
    const done = index + 1;
    if (done % 50 === 0 || done === tasks.length) {
      const elapsed = Math.round((Date.now() - started) / 1000);
      console.log(`  · progress ${done}/${tasks.length} (${created} created, ${updated} updated, ${elapsed}s)`);
    }
  });

  const elapsed = Math.round((Date.now() - started) / 1000);
  console.log(
    `✅ NCERT MMD practice: ${created} created, ${updated} updated in ${elapsed}s · ${skippedNoRaw} chapters without JSON · ${skippedNoUnit} skipped (no unitId)`,
  );
  return { created, updated, skippedNoUnit, skippedNoRaw };
}
