#!/usr/bin/env node
/**
 * Seed Postgres ontology_* tables from consolidation/seeds CSVs.
 * Usage: node seed-ontology-catalog.mjs
 * Requires DATABASE_URL (or Prisma default from .env via dotenv if present).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEEDS = path.join(__dirname, 'consolidation/seeds');
const prisma = new PrismaClient();

function parseCsv(text) {
  const rows = [];
  let i = 0;
  let field = '';
  let row = [];
  let inQuotes = false;
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (c === ',') {
      row.push(field);
      field = '';
      i++;
      continue;
    }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
      field = '';
      i++;
      continue;
    }
    field += c;
    i++;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows[0];
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? '';
    });
    return obj;
  });
}

function readCsv(name) {
  const p = path.join(SEEDS, name);
  return parseCsv(fs.readFileSync(p, 'utf8'));
}

function num(v, fallback = null) {
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

async function main() {
  const chapters = readCsv('chapters.csv');
  console.log(`Seeding ${chapters.length} chapters…`);
  for (const r of chapters) {
    await prisma.ontologyChapter.upsert({
      where: { chapterCode: r.chapter_code },
      create: {
        chapterCode: r.chapter_code,
        titleEn: r.title_en,
        grade: num(r.grade, 0),
        ncertClass: r.ncert_class,
        sortOrder: num(r.sort_order, 0),
        cognitiveLoad: num(r.cognitive_load),
        estimatedMin: num(r.estimated_min),
        bigIdeaEn: r.big_idea_en || null,
        status: r.status || 'active',
      },
      update: {
        titleEn: r.title_en,
        grade: num(r.grade, 0),
        ncertClass: r.ncert_class,
        sortOrder: num(r.sort_order, 0),
        cognitiveLoad: num(r.cognitive_load),
        estimatedMin: num(r.estimated_min),
        bigIdeaEn: r.big_idea_en || null,
        status: r.status || 'active',
      },
    });
  }

  const seededChapterCodes = chapters.map((r) => r.chapter_code).filter(Boolean);
  const deactivatedChapters = await prisma.ontologyChapter.updateMany({
    where: {
      subject: 'math',
      status: 'active',
      chapterCode: { notIn: seededChapterCodes },
    },
    data: { status: 'inactive' },
  });
  console.log(`Deactivated ${deactivatedChapters.count} math chapters not in the current catalog.`);

  const concepts = readCsv('concepts.csv');
  console.log(`Seeding ${concepts.length} concepts…`);
  for (const r of concepts) {
    await prisma.ontologyConcept.upsert({
      where: { conceptId: r.concept_id },
      create: {
        conceptId: r.concept_id,
        conceptCode: r.concept_code,
        conceptName: r.concept_name,
        description: r.description || null,
        chapterCode: r.chapter_code || null,
        grade: num(r.grade),
        difficulty: r.difficulty || null,
        importanceWeight: num(r.importance_weight),
        bloomLevel: r.bloom_level || null,
        status: r.status || 'active',
        aliases: r.aliases || null,
      },
      update: {
        conceptCode: r.concept_code,
        conceptName: r.concept_name,
        description: r.description || null,
        chapterCode: r.chapter_code || null,
        grade: num(r.grade),
        difficulty: r.difficulty || null,
        importanceWeight: num(r.importance_weight),
        bloomLevel: r.bloom_level || null,
        status: r.status || 'active',
        aliases: r.aliases || null,
      },
    });
  }

  const class9ChapterCodes = chapters
    .filter((r) => num(r.grade) === 9)
    .map((r) => r.chapter_code)
    .filter(Boolean);
  const deactivatedConcepts = await prisma.ontologyConcept.updateMany({
    where: {
      status: 'active',
      chapterCode: { startsWith: 'C9-', notIn: class9ChapterCodes },
    },
    data: { status: 'inactive' },
  });
  console.log(`Deactivated ${deactivatedConcepts.count} leftover Class 9 math concepts.`);

  const los = readCsv('learning_outcomes.csv');
  console.log(`Seeding ${los.length} LOs…`);
  for (const r of los) {
    await prisma.ontologyLearningOutcome.upsert({
      where: { loId: r.lo_id },
      create: {
        loId: r.lo_id,
        loCode: r.lo_code,
        conceptId: r.concept_id,
        conceptCode: r.concept_code,
        loStatement: r.lo_statement,
        bloomLevel: r.bloom_level || null,
        status: r.status || 'active',
      },
      update: {
        loCode: r.lo_code,
        conceptId: r.concept_id,
        conceptCode: r.concept_code,
        loStatement: r.lo_statement,
        bloomLevel: r.bloom_level || null,
        status: r.status || 'active',
      },
    });
  }

  const skills = readCsv('skills.csv');
  console.log(`Seeding ${skills.length} skills…`);
  for (const r of skills) {
    await prisma.ontologySkill.upsert({
      where: { skillId: r.skill_id },
      create: {
        skillId: r.skill_id,
        skillCode: r.skill_code,
        skillName: r.skill_name,
        loId: r.lo_id,
        loCode: r.lo_code,
        conceptId: r.concept_id,
        conceptCode: r.concept_code,
        difficulty: r.difficulty || null,
        learningOutcomeText: r.learning_outcome_text || null,
        status: r.status || 'active',
      },
      update: {
        skillCode: r.skill_code,
        skillName: r.skill_name,
        loId: r.lo_id,
        loCode: r.lo_code,
        conceptId: r.concept_id,
        conceptCode: r.concept_code,
        difficulty: r.difficulty || null,
        learningOutcomeText: r.learning_outcome_text || null,
        status: r.status || 'active',
      },
    });
  }

  const misc = readCsv('misconceptions.csv');
  console.log(`Seeding ${misc.length} misconceptions…`);
  for (const r of misc) {
    await prisma.ontologyMisconception.upsert({
      where: { misconceptionId: r.misconception_id },
      create: {
        misconceptionId: r.misconception_id,
        misconceptionCode: r.misconception_code,
        label: r.label,
        description: r.description || null,
        severityDefault: r.severity_default || null,
        mapsToErrorCode: r.maps_to_error_code || null,
        source: r.source || null,
        aliases: r.aliases || null,
        embeddingText: r.embedding_text || null,
        firstSeenChapters: r.first_seen_chapters || null,
        status: r.status || 'active',
      },
      update: {
        misconceptionCode: r.misconception_code,
        label: r.label,
        description: r.description || null,
        severityDefault: r.severity_default || null,
        mapsToErrorCode: r.maps_to_error_code || null,
        source: r.source || null,
        aliases: r.aliases || null,
        embeddingText: r.embedding_text || null,
        firstSeenChapters: r.first_seen_chapters || null,
        status: r.status || 'active',
      },
    });
  }

  const strengths = readCsv('strengths.csv');
  console.log(`Seeding ${strengths.length} strengths…`);
  for (const r of strengths) {
    await prisma.ontologyStrength.upsert({
      where: { strengthId: r.strength_id },
      create: {
        strengthId: r.strength_id,
        strengthCode: r.strength_code,
        label: r.label,
        description: r.description || null,
        aliases: r.aliases || null,
        embeddingText: r.embedding_text || null,
        firstSeenChapters: r.first_seen_chapters || null,
        status: r.status || 'active',
      },
      update: {
        strengthCode: r.strength_code,
        label: r.label,
        description: r.description || null,
        aliases: r.aliases || null,
        embeddingText: r.embedding_text || null,
        firstSeenChapters: r.first_seen_chapters || null,
        status: r.status || 'active',
      },
    });
  }

  const chapterConcepts = readCsv('chapter_concepts.csv');
  console.log(`Seeding ${chapterConcepts.length} chapter↔concept…`);
  for (const r of chapterConcepts) {
    await prisma.ontologyChapterConcept.upsert({
      where: {
        chapterCode_conceptId: {
          chapterCode: r.chapter_code,
          conceptId: r.concept_id,
        },
      },
      create: {
        chapterCode: r.chapter_code,
        conceptId: r.concept_id,
        conceptCode: r.concept_code,
        importanceWeight: num(r.importance_weight, 0),
      },
      update: {
        conceptCode: r.concept_code,
        importanceWeight: num(r.importance_weight, 0),
      },
    });
  }

  const skillMisc = readCsv('skill_misconceptions.csv');
  console.log(`Seeding ${skillMisc.length} skill↔misc…`);
  for (const r of skillMisc) {
    await prisma.ontologySkillMisconception.upsert({
      where: {
        skillId_misconceptionId: {
          skillId: r.skill_id,
          misconceptionId: r.misconception_id,
        },
      },
      create: { skillId: r.skill_id, misconceptionId: r.misconception_id },
      update: {},
    });
  }

  const skillStr = readCsv('skill_strengths.csv');
  console.log(`Seeding ${skillStr.length} skill↔strength…`);
  for (const r of skillStr) {
    await prisma.ontologySkillStrength.upsert({
      where: {
        skillId_strengthId: {
          skillId: r.skill_id,
          strengthId: r.strength_id,
        },
      },
      create: { skillId: r.skill_id, strengthId: r.strength_id },
      update: {},
    });
  }

  console.log('Ontology catalog seed complete.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
