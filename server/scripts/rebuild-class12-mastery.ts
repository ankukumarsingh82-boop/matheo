/**
 * Guarded Class 12 mastery repair.
 *
 * Scope only:
 * - ConceptLesson / ConceptStep / ConceptProgress for CLASS_12
 * - ContentDraft linked to those lessons
 * - Problem rows linked to those lessons
 *
 * It explicitly does NOT touch:
 * - Unit
 * - SubUnit
 * - Concept
 * - MarkingScheme
 * - generic unlinked problems
 *
 * Behavior:
 * - linked problems with no attempts/wrong-notes are hard-deleted
 * - linked problems with user history are unlinked from mastery (conceptLessonId=null)
 *   so the old rows stop appearing in curriculum mastery without destroying
 *   unrelated user records
 *
 * Run:
 *   cd server
 *   npx ts-node scripts/rebuild-class12-mastery.ts          # dry run
 *   npx ts-node scripts/rebuild-class12-mastery.ts --apply  # apply
 */
import { PrismaClient } from '@prisma/client';
import { NCERT_CHAPTERS } from '../src/common/curriculum/ncert-chapters';
import {
  buildClass12OcrSteps,
  class12OcrBigIdea,
  getClass12OcrNote,
} from '../src/common/curriculum/concept-content/class12-ocr';
import { seedNcertPracticeFromMmd } from '../prisma/seed-ncert-practice';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

async function main() {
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

  const [conceptSteps, conceptProgress, contentDrafts] = await Promise.all([
    lessonIds.length ? prisma.conceptStep.count({ where: { lessonId: { in: lessonIds } } }) : 0,
    lessonIds.length ? prisma.conceptProgress.count({ where: { lessonId: { in: lessonIds } } }) : 0,
    lessonIds.length ? prisma.contentDraft.count({ where: { conceptLessonId: { in: lessonIds } } }) : 0,
  ]);

  const report = {
    apply: APPLY,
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
  };

  if (!APPLY) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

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

    const units = await tx.unit.findMany({ select: { id: true, name: true } });
    const unitByName: Record<string, string> = Object.fromEntries(units.map((unit) => [unit.name, unit.id]));

    for (const chapter of class12Chapters) {
      const note = getClass12OcrNote(chapter.chapterCode);
      const bigIdea = class12OcrBigIdea(chapter.chapterCode, chapter.bigIdeaEn);
      const unitKey = unitByName[chapter.titleKo] ? chapter.titleKo : chapter.koUnit ?? chapter.titleKo;
      const unitId = unitByName[unitKey] ?? null;

      const lesson = await tx.conceptLesson.upsert({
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
          unitId,
          subUnitId: null,
        },
      });

      const stepRecords = note ? buildClass12OcrSteps(note) : [];
      for (let i = 0; i < stepRecords.length; i++) {
        const step = stepRecords[i];
        await tx.conceptStep.create({
          data: {
            lessonId: lesson.id,
            stepIndex: i + 1,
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
          },
        });
      }
    }
  });

  const seedResult = await seedNcertPracticeFromMmd(prisma, { grades: [12] });
  console.log(
    JSON.stringify(
      {
        ...report,
        reseeded: true,
        seedResult,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
