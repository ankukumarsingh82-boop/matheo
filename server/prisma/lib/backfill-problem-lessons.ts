import type { PrismaClient } from '@prisma/client';

/**
 * Link legacy seed problems to ConceptLessons by matching the chapter token in
 * Problem.source (e.g. "Class 11 · Sets · Q1" → titleEn "Sets").
 */
export async function backfillProblemLessons(
  prisma: PrismaClient,
  opts?: { verbose?: boolean },
): Promise<{ linked: number; skipped: number; total: number }> {
  console.log('🔗 Backfilling Problem.conceptLessonId by chapter name...');

  const problems = await prisma.problem.findMany({
    where: { conceptLessonId: null },
    select: { id: true, source: true },
  });
  const lessons = await prisma.conceptLesson.findMany({
    select: { id: true, titleEn: true, titleKo: true, chapterCode: true },
  });

  const titleToId = new Map<string, string>();
  for (const l of lessons) {
    titleToId.set(l.titleEn.toLowerCase(), l.id);
    titleToId.set(l.titleKo.toLowerCase(), l.id);
  }

  let linked = 0;
  let skipped = 0;

  function findLesson(source: string): string | undefined {
    const parts = source.split('·').map((s) => s.trim());
    const raw = (parts[1] || '').toLowerCase();
    if (!raw) return undefined;
    if (/[가-힣]/.test(raw)) return undefined;

    if (titleToId.has(raw)) return titleToId.get(raw);
    for (const l of lessons) {
      const t = l.titleEn.toLowerCase();
      if (t.includes(raw) || raw.includes(t)) return l.id;
    }
    const firstWord = raw.split(/\s+/)[0];
    for (const l of lessons) {
      const t = l.titleEn.toLowerCase();
      if (t.startsWith(firstWord)) return l.id;
    }
    return undefined;
  }

  for (const p of problems) {
    const lessonId = findLesson(p.source || '');
    if (lessonId) {
      await prisma.problem.update({
        where: { id: p.id },
        data: { conceptLessonId: lessonId },
      });
      linked++;
    } else {
      skipped++;
      if (opts?.verbose) console.log(`  · skip: ${p.source}`);
    }
  }

  console.log(`✅ Backfill: ${linked} linked · ${skipped} skipped (of ${problems.length})`);
  return { linked, skipped, total: problems.length };
}
