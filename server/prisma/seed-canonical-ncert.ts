import { PrismaClient } from '@prisma/client';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { NCERT_CHAPTERS } from '../src/common/curriculum/ncert-chapters';

const prisma = new PrismaClient();
const DATA_DIR = path.resolve(__dirname, '..', '..', 'services', 'data', 'ncert');
const PROBLEM_SOURCE_PREFIX = 'NCERT_ALIGNED_GENERATED';

type Difficulty = 'MIDDLE' | 'UPPER_MIDDLE' | 'SEMI_KILLER' | 'KILLER';
type GradeLevel = 'CLASS_7' | 'CLASS_8' | 'CLASS_9' | 'CLASS_10' | 'CLASS_11' | 'CLASS_12';
type NcertClass = GradeLevel;

type CurriculumFile = {
  classes: Array<{
    classLevel: number;
    ncertClass: NcertClass;
    chapters: Array<{
      chapterCode: string;
      chapterNumber: number;
      titleEn: string;
      titleHi?: string;
      unitName: string;
      bigIdea: string;
      estimatedMinutes?: number;
      difficultyLevel?: number;
      prerequisiteChapterCodes?: string[];
    }>;
  }>;
};

type ConceptsFile = {
  concepts: Array<{
    conceptCode: string;
    classLevel: number;
    chapterCode: string;
    name: string;
    prerequisiteConceptCodes?: string[];
  }>;
};

type ProblemsFile = {
  problems: Array<{
    problemKey: string;
    source: string;
    classLevel: number;
    ncertClass: NcertClass;
    chapterCode: string;
    body: string;
    answer: string;
    difficultyLevel?: number;
    estimatedTimeSec?: number;
    conceptCodes?: string[];
    expectedSolutionSteps?: string[];
    hints?: string[];
    solution?: { explanation?: string; steps?: string[]; finalAnswer?: string };
  }>;
};

const CURRENT_CHAPTER_CODE_BY_SLOT = new Map<string, string>(
  NCERT_CHAPTERS.map((chapter) => [`${chapter.ncertClass}::${chapter.chapterNumber}`, chapter.chapterCode] as const),
);

function readJson<T>(name: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8')) as T;
}

function gradeLevel(classLevel: number): GradeLevel {
  const value = `CLASS_${classLevel}` as GradeLevel;
  if (!['CLASS_7', 'CLASS_8', 'CLASS_9', 'CLASS_10', 'CLASS_11', 'CLASS_12'].includes(value)) {
    throw new Error(`Unsupported classLevel: ${classLevel}`);
  }
  return value;
}

function unitName(ncertClass: NcertClass, raw: string): string {
  return `${ncertClass} · ${raw}`;
}

function difficulty(level = 2): Difficulty {
  if (level >= 5) return 'KILLER';
  if (level >= 4) return 'SEMI_KILLER';
  if (level >= 3) return 'UPPER_MIDDLE';
  return 'MIDDLE';
}

function chapterSlotKey(ncertClass: NcertClass, chapterNumber: number): string {
  return `${ncertClass}::${chapterNumber}`;
}

async function clearCanonicalProblems() {
  let deleted = 0;
  for (;;) {
    const batch = await prisma.problem.findMany({
      where: { source: { startsWith: PROBLEM_SOURCE_PREFIX } },
      select: { id: true },
      take: 250,
    });
    if (batch.length === 0) break;
    await prisma.problem.deleteMany({ where: { id: { in: batch.map((row: { id: string }) => row.id) } } });
    deleted += batch.length;
    if (deleted % 1000 === 0) console.log(`  · deleted ${deleted} old canonical problems...`);
  }
  console.log(`  · deleted ${deleted} old canonical problems`);
}

async function main() {
  console.log(`🌱 Seeding canonical NCERT data from ${DATA_DIR}`);

  const curriculum = readJson<CurriculumFile>('curriculum.ncert-math-7-12.json');
  const concepts = readJson<ConceptsFile>('concepts.ncert-math-7-12.json');
  const problems = readJson<ProblemsFile>('problems.ncert-math-7-12.json');
  const mathematics = await prisma.subject.upsert({
    where: { slug: 'mathematics' },
    update: { name: 'Mathematics', color: '#2563eb', order: 1, isVisible: true },
    create: { slug: 'mathematics', name: 'Mathematics', color: '#2563eb', order: 1 },
  });

  const chapterToUnit = new Map<string, string>();
  const chapterToLesson = new Map<string, string>();
  const conceptToId = new Map<string, string>();
  const legacyChapterCodeMap = new Map<string, string>();

  let units = 0;
  let lessons = 0;
  for (const cls of curriculum.classes) {
    const grade = gradeLevel(cls.classLevel);
    for (const chapter of cls.chapters) {
      const resolvedChapterCode =
        CURRENT_CHAPTER_CODE_BY_SLOT.get(chapterSlotKey(cls.ncertClass, chapter.chapterNumber)) ??
        chapter.chapterCode;
      const unit = await prisma.unit.upsert({
        where: { name: unitName(cls.ncertClass, chapter.unitName) },
        update: { gradeLevels: [grade], order: chapter.chapterNumber },
        create: {
          name: unitName(cls.ncertClass, chapter.unitName),
          gradeLevels: [grade],
          order: chapter.chapterNumber,
        },
        select: { id: true },
      });
      units++;
      legacyChapterCodeMap.set(chapter.chapterCode, resolvedChapterCode);
      legacyChapterCodeMap.set(resolvedChapterCode, resolvedChapterCode);
      chapterToUnit.set(chapter.chapterCode, unit.id);
      chapterToUnit.set(resolvedChapterCode, unit.id);

      const lesson = await prisma.conceptLesson.upsert({
        where: { chapterCode: resolvedChapterCode },
        update: {
          ncertClass: cls.ncertClass,
          chapterNumber: chapter.chapterNumber,
          titleEn: chapter.titleEn,
          titleHi: chapter.titleHi || null,
          bigIdeaEn: chapter.bigIdea,
          estimatedMin: Math.max(1, Math.round((chapter.estimatedMinutes ?? 60) / 15)),
          cognitiveLoad: Math.max(0, Math.min(3, chapter.difficultyLevel ?? 1)),
          prerequisiteCodes: chapter.prerequisiteChapterCodes ?? [],
          subjectId: mathematics.id,
          unitId: unit.id,
        },
        create: {
          chapterCode: resolvedChapterCode,
          ncertClass: cls.ncertClass,
          chapterNumber: chapter.chapterNumber,
          titleKo: chapter.titleEn,
          titleEn: chapter.titleEn,
          titleHi: chapter.titleHi || null,
          bigIdeaKo: chapter.bigIdea,
          bigIdeaEn: chapter.bigIdea,
          estimatedMin: Math.max(1, Math.round((chapter.estimatedMinutes ?? 60) / 15)),
          cognitiveLoad: Math.max(0, Math.min(3, chapter.difficultyLevel ?? 1)),
          prerequisiteCodes: chapter.prerequisiteChapterCodes ?? [],
          subjectId: mathematics.id,
          unitId: unit.id,
        },
        select: { id: true },
      });
      lessons++;
      chapterToLesson.set(chapter.chapterCode, lesson.id);
      chapterToLesson.set(resolvedChapterCode, lesson.id);
    }
  }
  console.log(`  · upserted ${units} units and ${lessons} concept lessons`);

  let conceptCount = 0;
  for (const item of concepts.concepts) {
    const resolvedChapterCode = legacyChapterCodeMap.get(item.chapterCode) ?? item.chapterCode;
    const concept = await prisma.concept.upsert({
      where: { code: item.conceptCode },
      update: {
        name: item.name,
        gradeLevel: gradeLevel(item.classLevel),
        prerequisiteConceptIds: item.prerequisiteConceptCodes ?? [],
        unitId: chapterToUnit.get(resolvedChapterCode) ?? null,
      },
      create: {
        code: item.conceptCode,
        name: item.name,
        gradeLevel: gradeLevel(item.classLevel),
        prerequisiteConceptIds: item.prerequisiteConceptCodes ?? [],
        unitId: chapterToUnit.get(resolvedChapterCode) ?? null,
      },
      select: { id: true },
    });
    conceptToId.set(item.conceptCode, concept.id);
    conceptCount++;
  }
  console.log(`  · upserted ${conceptCount} concepts`);

  await clearCanonicalProblems();

  let problemCount = 0;
  let skipped = 0;
  for (const item of problems.problems) {
    const resolvedChapterCode = legacyChapterCodeMap.get(item.chapterCode) ?? item.chapterCode;
    const unitId = chapterToUnit.get(resolvedChapterCode);
    if (!unitId) {
      skipped++;
      continue;
    }

    const problem = await prisma.problem.create({
      data: {
        source: `${PROBLEM_SOURCE_PREFIX} · ${item.problemKey}`,
        unitId,
        conceptLessonId: chapterToLesson.get(resolvedChapterCode) ?? null,
        difficulty: difficulty(item.difficultyLevel),
        difficultyLevel: item.difficultyLevel ?? 2,
        expectedTimeSec: item.estimatedTimeSec ?? null,
        body: item.body,
        answer: item.answer,
        concept: item.conceptCodes?.join(', ') ?? null,
        hint: item.hints?.[0] ?? null,
        expectedSolutionSteps: {
          steps: item.expectedSolutionSteps ?? item.solution?.steps ?? [],
          explanation: item.solution?.explanation ?? null,
          finalAnswer: item.solution?.finalAnswer ?? item.answer,
        } as any,
      },
      select: { id: true },
    });

    const links = (item.conceptCodes ?? [])
      .map((code) => conceptToId.get(code))
      .filter((id): id is string => !!id);
    if (links.length > 0) {
      await prisma.problemConcept.createMany({
        data: links.map((conceptId) => ({ problemId: problem.id, conceptId, weight: 1 })),
        skipDuplicates: true,
      });
    }

    problemCount++;
    if (problemCount % 1000 === 0) console.log(`  · inserted ${problemCount} problems...`);
  }

  console.log(`✅ Canonical NCERT seed complete: ${problemCount} problems, ${skipped} skipped`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
