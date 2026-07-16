import { PrismaClient } from '@prisma/client';
import { NCERT_CHAPTERS } from '../../common/curriculum/ncert-chapters';
import { UNIT_NAMES, UNIT_TO_GRADES } from '../../common/enums/unit.enum';
import {
  buildClass12OcrSteps,
  class12OcrBigIdea,
  getClass12OcrNote,
} from '../../common/curriculum/concept-content/class12-ocr';
import { seedNcertPracticeFromMmd } from '../../../prisma/seed-ncert-practice';

type RebuildOptions = {
  apply?: boolean;
};

type ReportProblem = {
  id: string;
  source: string;
  attempts: number;
  wrongNotes: number;
};

export type Class12MasteryRebuildResult = {
  apply: boolean;
  class12Lessons: number;
  conceptSteps: number;
  conceptProgress: number;
  contentDrafts: number;
  linkedProblems: number;
  deletableProblems: number;
  unlinkProblems: number;
  sampleUnlinkSources: ReportProblem[];
  reseeded?: boolean;
  seedResult?: Awaited<ReturnType<typeof seedNcertPracticeFromMmd>>;
};

type InspectionResult = {
  class12Chapters: typeof NCERT_CHAPTERS;
  lessonIds: string[];
  deletableProblemIds: string[];
  unlinkProblemIds: string[];
  report: Class12MasteryRebuildResult;
};

async function inspectClass12Mastery(prisma: PrismaClient): Promise<InspectionResult> {
  const class12Chapters = NCERT_CHAPTERS.filter((chapter) => chapter.ncertClass === 'CLASS_12');
  const lessons = await prisma.conceptLesson.findMany({
    where: { ncertClass: 'CLASS_12' },
    select: { id: true, chapterCode: true, titleEn: true },
  });
  const lessonIds = lessons.map((lesson) => lesson.id);

  const linkedProblems = lessonIds.length
    ? await prisma.problem.findMany({
        where: { conceptLessonId: { in: lessonIds } },
        select: {
          id: true,
          source: true,
          conceptLessonId: true,
          _count: {
            select: {
              attempts: true,
              wrongNotes: true,
              recommendations: true,
              steps: true,
              concepts: true,
            },
          },
        },
      })
    : [];

  const deletableProblemIds = linkedProblems
    .filter((problem) => problem._count.attempts === 0 && problem._count.wrongNotes === 0)
    .map((problem) => problem.id);
  const unlinkProblemIds = linkedProblems
    .filter((problem) => problem._count.attempts > 0 || problem._count.wrongNotes > 0)
    .map((problem) => problem.id);

  const conceptSteps = lessonIds.length
    ? await prisma.conceptStep.count({ where: { lessonId: { in: lessonIds } } })
    : 0;
  const conceptProgress = lessonIds.length
    ? await prisma.conceptProgress.count({ where: { lessonId: { in: lessonIds } } })
    : 0;
  const contentDrafts = lessonIds.length
    ? await prisma.contentDraft.count({ where: { conceptLessonId: { in: lessonIds } } })
    : 0;

  return {
    class12Chapters,
    lessonIds,
    deletableProblemIds,
    unlinkProblemIds,
    report: {
      apply: false,
      class12Lessons: lessons.length,
      conceptSteps,
      conceptProgress,
      contentDrafts,
      linkedProblems: linkedProblems.length,
      deletableProblems: deletableProblemIds.length,
      unlinkProblems: unlinkProblemIds.length,
      sampleUnlinkSources: linkedProblems
        .filter((problem) => unlinkProblemIds.includes(problem.id))
        .slice(0, 8)
        .map((problem) => ({
          id: problem.id,
          source: problem.source,
          attempts: problem._count.attempts,
          wrongNotes: problem._count.wrongNotes,
        })),
    },
  };
}

export async function rebuildClass12Mastery(
  prisma: PrismaClient,
  options: RebuildOptions = {},
): Promise<Class12MasteryRebuildResult> {
  const apply = options.apply === true;
  const inspection = await inspectClass12Mastery(prisma);
  const report: Class12MasteryRebuildResult = {
    ...inspection.report,
    apply,
  };

  if (!apply) {
    return report;
  }

  const mathematics = await prisma.subject.upsert({
    where: { slug: 'mathematics' },
    update: { name: 'Mathematics', color: '#2563eb', order: 1, isVisible: true },
    create: { slug: 'mathematics', name: 'Mathematics', color: '#2563eb', order: 1 },
  });

  const { class12Chapters, lessonIds, deletableProblemIds, unlinkProblemIds } = inspection;

  await prisma.$transaction(async (tx) => {
    if (lessonIds.length) {
      await tx.conceptProgress.deleteMany({ where: { lessonId: { in: lessonIds } } });
      await tx.contentDraft.deleteMany({ where: { conceptLessonId: { in: lessonIds } } });
    }

    if (unlinkProblemIds.length) {
      await tx.problem.updateMany({
        where: { id: { in: unlinkProblemIds } },
        data: { conceptLessonId: null },
      });
    }

    if (deletableProblemIds.length) {
      await tx.problem.deleteMany({ where: { id: { in: deletableProblemIds } } });
    }

    if (lessonIds.length) {
      await tx.conceptLesson.deleteMany({ where: { id: { in: lessonIds } } });
    }
  });

  const chapterUnitNames = class12Chapters.map((chapter) => chapter.titleKo);
  const units = await prisma.unit.findMany({
    where: { name: { in: chapterUnitNames } },
    select: { id: true, name: true, gradeLevels: true },
  });
  const existingUnitByName = new Map(units.map((unit) => [unit.name, unit]));
  for (const unitName of chapterUnitNames) {
    const existing = existingUnitByName.get(unitName);
    const gradeLevels = UNIT_TO_GRADES[unitName] ?? ['CLASS_12'];
    if (!existing) {
      const created = await prisma.unit.create({
        data: {
          name: unitName,
          order: Math.max(0, UNIT_NAMES.indexOf(unitName)),
          gradeLevels: gradeLevels as any,
        },
        select: { id: true, name: true, gradeLevels: true },
      });
      existingUnitByName.set(unitName, created);
      continue;
    }

    if (!existing.gradeLevels.includes('CLASS_12')) {
      const mergedGrades = Array.from(new Set([...existing.gradeLevels, 'CLASS_12']));
      const updated = await prisma.unit.update({
        where: { id: existing.id },
        data: { gradeLevels: { set: mergedGrades as any } },
        select: { id: true, name: true, gradeLevels: true },
      });
      existingUnitByName.set(unitName, updated);
    }
  }

  const unitByName: Record<string, string> = Object.fromEntries(
    Array.from(existingUnitByName.values()).map((unit) => [unit.name, unit.id]),
  );

  for (const chapter of class12Chapters) {
    const note = getClass12OcrNote(chapter.chapterCode);
    const bigIdea = class12OcrBigIdea(chapter.chapterCode, chapter.bigIdeaEn);
    const unitId = unitByName[chapter.titleKo] ?? null;

    const lesson = await prisma.conceptLesson.upsert({
      where: { chapterCode: chapter.chapterCode },
      update: {
        ncertClass: chapter.ncertClass,
        chapterNumber: chapter.chapterNumber,
        titleKo: chapter.titleKo,
        titleEn: chapter.titleEn,
        titleHi: chapter.titleHi ?? null,
        bigIdeaKo: bigIdea,
        bigIdeaEn: bigIdea,
        bigIdeaHi: bigIdea,
        estimatedMin: chapter.estimatedMin,
        cognitiveLoad: chapter.cognitiveLoad,
        prerequisiteCodes: chapter.prerequisites,
        subjectId: mathematics.id,
        unitId,
        subUnitId: null,
      },
      create: {
        ncertClass: chapter.ncertClass,
        chapterNumber: chapter.chapterNumber,
        chapterCode: chapter.chapterCode,
        titleKo: chapter.titleKo,
        titleEn: chapter.titleEn,
        titleHi: chapter.titleHi ?? null,
        bigIdeaKo: bigIdea,
        bigIdeaEn: bigIdea,
        bigIdeaHi: bigIdea,
        estimatedMin: chapter.estimatedMin,
        cognitiveLoad: chapter.cognitiveLoad,
        prerequisiteCodes: chapter.prerequisites,
        subjectId: mathematics.id,
        unitId,
        subUnitId: null,
      },
    });

    const stepRecords = note ? buildClass12OcrSteps(note) : [];
    if (!stepRecords.length) continue;

    await prisma.conceptStep.createMany({
      data: stepRecords.map((step, index) => ({
        lessonId: lesson.id,
        stepIndex: index + 1,
        kind: step.kind,
        titleKo: step.titleKo,
        titleEn: step.titleEn,
        titleHi: step.titleHi ?? null,
        bodyKo: step.bodyKo,
        bodyEn: step.bodyEn,
        bodyHi: step.bodyHi ?? null,
        visualType: step.visualType ?? null,
        visualUrl: step.visualUrl ?? null,
        visualData: step.visualData ?? null,
        misconception: step.misconception ?? null,
        workedSteps: step.workedSteps ?? null,
        retrievalCheck: step.retrievalCheck ?? null,
        reflectPrompts: step.reflectPrompts ?? null,
      })),
    });
  }

  const previousSeedConcurrency = process.env.NCERT_SEED_CONCURRENCY;
  if (!previousSeedConcurrency) process.env.NCERT_SEED_CONCURRENCY = '1';
  let seedResult: Awaited<ReturnType<typeof seedNcertPracticeFromMmd>>;
  try {
    seedResult = await seedNcertPracticeFromMmd(prisma, { grades: [12] });
  } finally {
    if (previousSeedConcurrency == null) delete process.env.NCERT_SEED_CONCURRENCY;
    else process.env.NCERT_SEED_CONCURRENCY = previousSeedConcurrency;
  }
  return {
    ...report,
    reseeded: true,
    seedResult,
  };
}
