#!/usr/bin/env node
/**
 * Seed Postgres ontology_* tables from the physics catalog JSON.
 * Usage (from matheo/server): npm run db:seed-physics-ontology
 *
 * Isolated from db:seed-ontology (math CSV path). Physics chapters use
 * subject=physics and namespaced PKs (PC0401 / PS0401 / PM0401).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const CHAPTERS_DIR = path.join(ROOT, 'chapters');
const REPR_PATH = path.join(ROOT, 'representations.json');
const MANIFEST_PATH = path.join(ROOT, 'manifest.json');
const SERVER_ROOT = path.resolve(__dirname, '../../../../../');

async function loadDotenv() {
  try {
    const dotenv = await import('dotenv');
    dotenv.config({ path: path.join(SERVER_ROOT, '.env') });
    dotenv.config({ path: path.join(SERVER_ROOT, 'prisma', '.env') });
  } catch {
    // PrismaClient still reads process.env.DATABASE_URL
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function listChapterFiles() {
  const manifest = readJson(MANIFEST_PATH);
  const files = [];
  for (const cls of Object.values(manifest.classes ?? {})) {
    for (const ch of cls.chapters ?? []) {
      if (ch.status && ch.status !== 'active') continue;
      files.push(path.join(ROOT, ch.path));
    }
  }
  if (files.length) return files;
  return fs
    .readdirSync(CHAPTERS_DIR, { recursive: true })
    .filter((f) => String(f).endsWith('.json'))
    .map((f) => path.join(CHAPTERS_DIR, f));
}

function csvJoin(arr) {
  if (!arr?.length) return null;
  return arr.join(', ');
}

async function seedRepresentations(prisma, representations) {
  console.log(`Seeding ${representations.length} representations…`);
  for (const r of representations) {
    await prisma.ontologyRepresentation.upsert({
      where: { representationId: r.representationId },
      create: {
        representationId: r.representationId,
        representationCode: r.representationCode,
        representationType: r.representationType,
        description: r.description || null,
        status: 'active',
      },
      update: {
        representationCode: r.representationCode,
        representationType: r.representationType,
        description: r.description || null,
        status: 'active',
      },
    });
  }
}

async function seedChapter(prisma, chapter) {
  console.log(`Seeding chapter ${chapter.chapterCode}…`);

  await prisma.ontologyChapter.upsert({
    where: { chapterCode: chapter.chapterCode },
    create: {
      chapterCode: chapter.chapterCode,
      titleEn: chapter.titleEn,
      grade: chapter.grade,
      ncertClass: chapter.ncertClass,
      sortOrder: chapter.sortOrder ?? 0,
      subject: 'physics',
      cognitiveLoad: chapter.cognitiveLoad ?? null,
      estimatedMin: chapter.estimatedMin ?? null,
      bigIdeaEn: chapter.bigIdeaEn || null,
      status: 'active',
    },
    update: {
      titleEn: chapter.titleEn,
      grade: chapter.grade,
      ncertClass: chapter.ncertClass,
      sortOrder: chapter.sortOrder ?? 0,
      subject: 'physics',
      cognitiveLoad: chapter.cognitiveLoad ?? null,
      estimatedMin: chapter.estimatedMin ?? null,
      bigIdeaEn: chapter.bigIdeaEn || null,
      status: 'active',
    },
  });

  const conceptByCode = new Map();
  for (const c of chapter.concepts) {
    conceptByCode.set(c.conceptCode, c.conceptId);
    await prisma.ontologyConcept.upsert({
      where: { conceptId: c.conceptId },
      create: {
        conceptId: c.conceptId,
        conceptCode: c.conceptCode,
        conceptName: c.conceptName,
        description: c.description || null,
        chapterCode: chapter.chapterCode,
        grade: chapter.grade,
        importanceWeight: c.importanceWeight ?? null,
        status: 'active',
        aliases: csvJoin(c.aliases),
      },
      update: {
        conceptCode: c.conceptCode,
        conceptName: c.conceptName,
        description: c.description || null,
        chapterCode: chapter.chapterCode,
        grade: chapter.grade,
        importanceWeight: c.importanceWeight ?? null,
        status: 'active',
        aliases: csvJoin(c.aliases),
      },
    });
    await prisma.ontologyChapterConcept.upsert({
      where: {
        chapterCode_conceptId: {
          chapterCode: chapter.chapterCode,
          conceptId: c.conceptId,
        },
      },
      create: {
        chapterCode: chapter.chapterCode,
        conceptId: c.conceptId,
        conceptCode: c.conceptCode,
        importanceWeight: c.importanceWeight ?? 0,
      },
      update: {
        conceptCode: c.conceptCode,
        importanceWeight: c.importanceWeight ?? 0,
      },
    });
  }

  for (const c of chapter.concepts) {
    for (const sc of c.subconcepts) {
      await prisma.ontologySubConcept.upsert({
        where: { subconceptId: sc.subconceptId },
        create: {
          subconceptId: sc.subconceptId,
          subconceptCode: sc.subconceptCode,
          name: sc.name,
          description: sc.description || null,
          conceptId: c.conceptId,
          sortOrder: sc.sortOrder,
          status: 'active',
        },
        update: {
          subconceptCode: sc.subconceptCode,
          name: sc.name,
          description: sc.description || null,
          conceptId: c.conceptId,
          sortOrder: sc.sortOrder,
          status: 'active',
        },
      });
    }
  }

  const formulaByCode = new Map();
  for (const f of chapter.formulas) {
    formulaByCode.set(f.formulaCode, f.formulaId);
    const conceptId = conceptByCode.get(f.conceptCode);
    if (!conceptId) throw new Error(`Formula ${f.formulaCode} has unknown concept ${f.conceptCode}`);
    await prisma.ontologyFormula.upsert({
      where: { formulaId: f.formulaId },
      create: {
        formulaId: f.formulaId,
        formulaCode: f.formulaCode,
        conceptId,
        expression: f.expression,
        variables: f.variables ?? undefined,
        conditions: f.conditions || null,
        units: f.units || null,
        status: 'active',
      },
      update: {
        formulaCode: f.formulaCode,
        conceptId,
        expression: f.expression,
        variables: f.variables ?? undefined,
        conditions: f.conditions || null,
        units: f.units || null,
        status: 'active',
      },
    });
  }

  const skillByCode = new Map();
  for (const s of chapter.skills) {
    skillByCode.set(s.skillCode, s.skillId);
    const conceptId = conceptByCode.get(s.conceptCode);
    if (!conceptId) throw new Error(`Skill ${s.skillCode} has unknown concept ${s.conceptCode}`);
    await prisma.ontologySkill.upsert({
      where: { skillId: s.skillId },
      create: {
        skillId: s.skillId,
        skillCode: s.skillCode,
        skillName: s.skillName,
        loId: null,
        loCode: null,
        conceptId,
        conceptCode: s.conceptCode,
        subconceptId: s.subconceptId,
        skillType: s.skillType || null,
        observableAction: s.observableAction || null,
        skillTriggers: s.skillTriggers ?? undefined,
        learningOutcomeText: s.observableAction || null,
        status: 'active',
      },
      update: {
        skillCode: s.skillCode,
        skillName: s.skillName,
        loId: null,
        loCode: null,
        conceptId,
        conceptCode: s.conceptCode,
        subconceptId: s.subconceptId,
        skillType: s.skillType || null,
        observableAction: s.observableAction || null,
        skillTriggers: s.skillTriggers ?? undefined,
        learningOutcomeText: s.observableAction || null,
        status: 'active',
      },
    });
  }

  for (const m of chapter.misconceptions) {
    const primaryConceptId = conceptByCode.get(m.primaryConceptCode) ?? null;
    const embeddingText = [
      m.label,
      m.description,
      m.correctPrinciple,
      ...(m.diagnosticTrigger ?? []),
    ]
      .filter(Boolean)
      .join(' ');
    await prisma.ontologyMisconception.upsert({
      where: { misconceptionId: m.misconceptionId },
      create: {
        misconceptionId: m.misconceptionId,
        misconceptionCode: m.misconceptionCode,
        label: m.label,
        description: m.description || null,
        correctPrinciple: m.correctPrinciple || null,
        diagnosticTrigger: m.diagnosticTrigger ?? undefined,
        primaryConceptId,
        mapsToErrorCode: m.mapsToErrorCode || null,
        source: 'canonical',
        aliases: csvJoin(m.aliases),
        embeddingText,
        firstSeenChapters: chapter.chapterCode,
        status: 'active',
      },
      update: {
        misconceptionCode: m.misconceptionCode,
        label: m.label,
        description: m.description || null,
        correctPrinciple: m.correctPrinciple || null,
        diagnosticTrigger: m.diagnosticTrigger ?? undefined,
        primaryConceptId,
        mapsToErrorCode: m.mapsToErrorCode || null,
        source: 'canonical',
        aliases: csvJoin(m.aliases),
        embeddingText,
        firstSeenChapters: chapter.chapterCode,
        status: 'active',
      },
    });
  }

  const skillIds = chapter.skills.map((s) => s.skillId);
  const conceptIds = chapter.concepts.map((c) => c.conceptId);

  await prisma.ontologySkillMisconception.deleteMany({ where: { skillId: { in: skillIds } } });
  await prisma.ontologySkillFormula.deleteMany({ where: { skillId: { in: skillIds } } });
  await prisma.ontologySkillRepresentation.deleteMany({ where: { skillId: { in: skillIds } } });
  await prisma.ontologySkillRelation.deleteMany({
    where: { OR: [{ fromSkillId: { in: skillIds } }, { toSkillId: { in: skillIds } }] },
  });
  await prisma.ontologyConceptRelation.deleteMany({
    where: { OR: [{ fromConceptId: { in: conceptIds } }, { toConceptId: { in: conceptIds } }] },
  });

  const miscByCode = new Map(chapter.misconceptions.map((m) => [m.misconceptionCode, m.misconceptionId]));

  for (const s of chapter.skills) {
    for (const code of s.misconceptionCodes ?? []) {
      const misconceptionId = miscByCode.get(code);
      if (!misconceptionId) throw new Error(`Skill ${s.skillCode} unknown misconception ${code}`);
      await prisma.ontologySkillMisconception.create({
        data: { skillId: s.skillId, misconceptionId },
      });
    }
    for (const code of s.formulaCodes ?? []) {
      const formulaId = formulaByCode.get(code);
      if (!formulaId) throw new Error(`Skill ${s.skillCode} unknown formula ${code}`);
      await prisma.ontologySkillFormula.create({
        data: { skillId: s.skillId, formulaId },
      });
    }
    for (const representationId of s.representationIds ?? []) {
      await prisma.ontologySkillRepresentation.create({
        data: { skillId: s.skillId, representationId },
      });
    }
  }

  for (const rel of chapter.conceptRelations ?? []) {
    const fromConceptId = conceptByCode.get(rel.fromConceptCode);
    const toConceptId = conceptByCode.get(rel.toConceptCode);
    if (!fromConceptId || !toConceptId) {
      throw new Error(`Concept relation ${rel.fromConceptCode} → ${rel.toConceptCode} has unknown ids`);
    }
    await prisma.ontologyConceptRelation.create({
      data: {
        fromConceptId,
        toConceptId,
        relationType: rel.relationType,
      },
    });
  }

  for (const rel of chapter.skillRelations ?? []) {
    const fromSkillId = skillByCode.get(rel.fromSkillCode);
    const toSkillId = skillByCode.get(rel.toSkillCode);
    if (!fromSkillId || !toSkillId) {
      throw new Error(`Skill relation ${rel.fromSkillCode} → ${rel.toSkillCode} has unknown ids`);
    }
    await prisma.ontologySkillRelation.create({
      data: {
        fromSkillId,
        toSkillId,
        relationType: rel.relationType,
      },
    });
  }

  console.log(
    `  ${chapter.concepts.length} concepts, ${chapter.skills.length} skills, ${chapter.misconceptions.length} misconceptions, ${chapter.formulas.length} formulas`,
  );
}

async function main() {
  await loadDotenv();
  const prisma = new PrismaClient();
  try {
    const reprCatalog = readJson(REPR_PATH);
    await seedRepresentations(prisma, reprCatalog.representations);
    const chapterFiles = listChapterFiles();
    if (!chapterFiles.length) throw new Error('No physics chapter JSON files found');
    for (const file of chapterFiles) {
      await seedChapter(prisma, readJson(file));
    }
    console.log('Physics ontology catalog seed complete.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
