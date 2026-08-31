#!/usr/bin/env node
/**
 * Publish physics ontology JSON into the Supabase KB (KB_DATABASE_URL).
 * Usage (from matheo/server): npm run db:publish-physics-ontology-kb
 *
 * Existing ontology rows stay tagged subject=math. This write uses subject=physics
 * and namespaced PKs (PC0401 / PS0401 / PM0401).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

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
    dotenv.config({ path: path.join(SERVER_ROOT, '..', '.env') });
  } catch {
    // env may already be set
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

function jsonValue(value) {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
}

function createPool(connectionString) {
  const config = {
    connectionString: connectionString.replace(/[?&]sslmode=[^&]*/gi, '').replace(/\?$/, ''),
    max: 3,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    application_name: 'matheo-physics-ontology-kb-publish',
    ssl: { rejectUnauthorized: false },
  };
  return new pg.Pool(config);
}

async function publishRepresentations(client, representations) {
  console.log(`Publishing ${representations.length} representations…`);
  for (const r of representations) {
    await client.query(
      `INSERT INTO ontology_representations (
         representation_id, representation_code, representation_type, description, status
       ) VALUES ($1, $2, $3, $4, 'active')
       ON CONFLICT (representation_id) DO UPDATE SET
         representation_code = EXCLUDED.representation_code,
         representation_type = EXCLUDED.representation_type,
         description = EXCLUDED.description,
         status = EXCLUDED.status`,
      [r.representationId, r.representationCode, r.representationType, r.description || null],
    );
  }
}

async function publishChapter(client, chapter) {
  console.log(`Publishing chapter ${chapter.chapterCode}…`);

  await client.query(
    `INSERT INTO ontology_chapters (
       chapter_code, title_en, grade, ncert_class, sort_order, subject,
       cognitive_load, estimated_min, big_idea_en, status
     ) VALUES ($1, $2, $3, $4, $5, 'physics', $6, $7, $8, 'active')
     ON CONFLICT (chapter_code) DO UPDATE SET
       title_en = EXCLUDED.title_en,
       grade = EXCLUDED.grade,
       ncert_class = EXCLUDED.ncert_class,
       sort_order = EXCLUDED.sort_order,
       subject = 'physics',
       cognitive_load = EXCLUDED.cognitive_load,
       estimated_min = EXCLUDED.estimated_min,
       big_idea_en = EXCLUDED.big_idea_en,
       status = EXCLUDED.status`,
    [
      chapter.chapterCode,
      chapter.titleEn,
      chapter.grade,
      chapter.ncertClass,
      chapter.sortOrder ?? 0,
      chapter.cognitiveLoad ?? null,
      chapter.estimatedMin ?? null,
      chapter.bigIdeaEn || null,
    ],
  );

  const conceptByCode = new Map();
  for (const c of chapter.concepts) {
    conceptByCode.set(c.conceptCode, c.conceptId);
    await client.query(
      `INSERT INTO ontology_concepts (
         concept_id, concept_code, concept_name, description, chapter_code,
         grade, importance_weight, status, aliases
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8)
       ON CONFLICT (concept_id) DO UPDATE SET
         concept_code = EXCLUDED.concept_code,
         concept_name = EXCLUDED.concept_name,
         description = EXCLUDED.description,
         chapter_code = EXCLUDED.chapter_code,
         grade = EXCLUDED.grade,
         importance_weight = EXCLUDED.importance_weight,
         status = EXCLUDED.status,
         aliases = EXCLUDED.aliases`,
      [
        c.conceptId,
        c.conceptCode,
        c.conceptName,
        c.description || null,
        chapter.chapterCode,
        chapter.grade,
        c.importanceWeight ?? null,
        csvJoin(c.aliases),
      ],
    );
    await client.query(
      `INSERT INTO ontology_chapter_concepts (
         chapter_code, concept_id, concept_code, importance_weight
       ) VALUES ($1, $2, $3, $4)
       ON CONFLICT (chapter_code, concept_id) DO UPDATE SET
         concept_code = EXCLUDED.concept_code,
         importance_weight = EXCLUDED.importance_weight`,
      [chapter.chapterCode, c.conceptId, c.conceptCode, c.importanceWeight ?? 0],
    );
  }

  for (const c of chapter.concepts) {
    for (const sc of c.subconcepts) {
      await client.query(
        `INSERT INTO ontology_subconcepts (
           subconcept_id, subconcept_code, name, description, concept_id, sort_order, status
         ) VALUES ($1, $2, $3, $4, $5, $6, 'active')
         ON CONFLICT (subconcept_id) DO UPDATE SET
           subconcept_code = EXCLUDED.subconcept_code,
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           concept_id = EXCLUDED.concept_id,
           sort_order = EXCLUDED.sort_order,
           status = EXCLUDED.status`,
        [sc.subconceptId, sc.subconceptCode, sc.name, sc.description || null, c.conceptId, sc.sortOrder],
      );
    }
  }

  const formulaByCode = new Map();
  for (const f of chapter.formulas) {
    formulaByCode.set(f.formulaCode, f.formulaId);
    const conceptId = conceptByCode.get(f.conceptCode);
    if (!conceptId) throw new Error(`Formula ${f.formulaCode} has unknown concept ${f.conceptCode}`);
    await client.query(
      `INSERT INTO ontology_formulas (
         formula_id, formula_code, concept_id, expression, variables, conditions, units, status
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, 'active')
       ON CONFLICT (formula_id) DO UPDATE SET
         formula_code = EXCLUDED.formula_code,
         concept_id = EXCLUDED.concept_id,
         expression = EXCLUDED.expression,
         variables = EXCLUDED.variables,
         conditions = EXCLUDED.conditions,
         units = EXCLUDED.units,
         status = EXCLUDED.status`,
      [
        f.formulaId,
        f.formulaCode,
        conceptId,
        f.expression,
        jsonValue(f.variables),
        f.conditions || null,
        f.units || null,
      ],
    );
  }

  const skillByCode = new Map();
  for (const s of chapter.skills) {
    skillByCode.set(s.skillCode, s.skillId);
    const conceptId = conceptByCode.get(s.conceptCode);
    if (!conceptId) throw new Error(`Skill ${s.skillCode} has unknown concept ${s.conceptCode}`);
    await client.query(
      `INSERT INTO ontology_skills (
         skill_id, skill_code, skill_name, lo_id, lo_code, concept_id, concept_code,
         subconcept_id, skill_type, observable_action, skill_triggers, learning_outcome_text, status
       ) VALUES ($1, $2, $3, NULL, NULL, $4, $5, $6, $7, $8, $9::jsonb, $8, 'active')
       ON CONFLICT (skill_id) DO UPDATE SET
         skill_code = EXCLUDED.skill_code,
         skill_name = EXCLUDED.skill_name,
         lo_id = NULL,
         lo_code = NULL,
         concept_id = EXCLUDED.concept_id,
         concept_code = EXCLUDED.concept_code,
         subconcept_id = EXCLUDED.subconcept_id,
         skill_type = EXCLUDED.skill_type,
         observable_action = EXCLUDED.observable_action,
         skill_triggers = EXCLUDED.skill_triggers,
         learning_outcome_text = EXCLUDED.learning_outcome_text,
         status = EXCLUDED.status`,
      [
        s.skillId,
        s.skillCode,
        s.skillName,
        conceptId,
        s.conceptCode,
        s.subconceptId,
        s.skillType || null,
        s.observableAction || null,
        jsonValue(s.skillTriggers),
      ],
    );
  }

  for (const m of chapter.misconceptions) {
    const primaryConceptId = conceptByCode.get(m.primaryConceptCode) ?? null;
    const embeddingText = [m.label, m.description, m.correctPrinciple, ...(m.diagnosticTrigger ?? [])]
      .filter(Boolean)
      .join(' ');
    await client.query(
      `INSERT INTO ontology_misconceptions (
         misconception_id, misconception_code, label, description, correct_principle,
         diagnostic_trigger, primary_concept_id, maps_to_error_code, source, aliases,
         embedding_text, first_seen_chapters, status
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, 'canonical', $9, $10, $11, 'active')
       ON CONFLICT (misconception_id) DO UPDATE SET
         misconception_code = EXCLUDED.misconception_code,
         label = EXCLUDED.label,
         description = EXCLUDED.description,
         correct_principle = EXCLUDED.correct_principle,
         diagnostic_trigger = EXCLUDED.diagnostic_trigger,
         primary_concept_id = EXCLUDED.primary_concept_id,
         maps_to_error_code = EXCLUDED.maps_to_error_code,
         source = EXCLUDED.source,
         aliases = EXCLUDED.aliases,
         embedding_text = EXCLUDED.embedding_text,
         first_seen_chapters = EXCLUDED.first_seen_chapters,
         status = EXCLUDED.status`,
      [
        m.misconceptionId,
        m.misconceptionCode,
        m.label,
        m.description || null,
        m.correctPrinciple || null,
        jsonValue(m.diagnosticTrigger),
        primaryConceptId,
        m.mapsToErrorCode || null,
        csvJoin(m.aliases),
        embeddingText,
        chapter.chapterCode,
      ],
    );
  }

  const skillIds = chapter.skills.map((s) => s.skillId);
  const conceptIds = chapter.concepts.map((c) => c.conceptId);

  await client.query(`DELETE FROM ontology_skill_misconceptions WHERE skill_id = ANY($1::text[])`, [skillIds]);
  await client.query(`DELETE FROM ontology_skill_formulas WHERE skill_id = ANY($1::text[])`, [skillIds]);
  await client.query(`DELETE FROM ontology_skill_representations WHERE skill_id = ANY($1::text[])`, [skillIds]);
  await client.query(
    `DELETE FROM ontology_skill_relations WHERE from_skill_id = ANY($1::text[]) OR to_skill_id = ANY($1::text[])`,
    [skillIds],
  );
  await client.query(
    `DELETE FROM ontology_concept_relations WHERE from_concept_id = ANY($1::text[]) OR to_concept_id = ANY($1::text[])`,
    [conceptIds],
  );

  const miscByCode = new Map(chapter.misconceptions.map((m) => [m.misconceptionCode, m.misconceptionId]));

  for (const s of chapter.skills) {
    for (const code of s.misconceptionCodes ?? []) {
      const misconceptionId = miscByCode.get(code);
      if (!misconceptionId) throw new Error(`Skill ${s.skillCode} unknown misconception ${code}`);
      await client.query(
        `INSERT INTO ontology_skill_misconceptions (skill_id, misconception_id) VALUES ($1, $2)`,
        [s.skillId, misconceptionId],
      );
    }
    for (const code of s.formulaCodes ?? []) {
      const formulaId = formulaByCode.get(code);
      if (!formulaId) throw new Error(`Skill ${s.skillCode} unknown formula ${code}`);
      await client.query(
        `INSERT INTO ontology_skill_formulas (skill_id, formula_id) VALUES ($1, $2)`,
        [s.skillId, formulaId],
      );
    }
    for (const representationId of s.representationIds ?? []) {
      await client.query(
        `INSERT INTO ontology_skill_representations (skill_id, representation_id) VALUES ($1, $2)`,
        [s.skillId, representationId],
      );
    }
  }

  for (const rel of chapter.conceptRelations ?? []) {
    const fromConceptId = conceptByCode.get(rel.fromConceptCode);
    const toConceptId = conceptByCode.get(rel.toConceptCode);
    if (!fromConceptId || !toConceptId) {
      throw new Error(`Concept relation ${rel.fromConceptCode} → ${rel.toConceptCode} has unknown ids`);
    }
    await client.query(
      `INSERT INTO ontology_concept_relations (from_concept_id, to_concept_id, relation_type)
       VALUES ($1, $2, $3)`,
      [fromConceptId, toConceptId, rel.relationType],
    );
  }

  for (const rel of chapter.skillRelations ?? []) {
    const fromSkillId = skillByCode.get(rel.fromSkillCode);
    const toSkillId = skillByCode.get(rel.toSkillCode);
    if (!fromSkillId || !toSkillId) {
      throw new Error(`Skill relation ${rel.fromSkillCode} → ${rel.toSkillCode} has unknown ids`);
    }
    await client.query(
      `INSERT INTO ontology_skill_relations (from_skill_id, to_skill_id, relation_type)
       VALUES ($1, $2, $3)`,
      [fromSkillId, toSkillId, rel.relationType],
    );
  }

  console.log(
    `  ${chapter.concepts.length} concepts, ${chapter.skills.length} skills, ${chapter.misconceptions.length} misconceptions, ${chapter.formulas.length} formulas`,
  );
}

async function main() {
  await loadDotenv();
  const url = process.env.KB_DATABASE_URL?.trim();
  if (!url) {
    throw new Error('KB_DATABASE_URL is not set');
  }

  const pool = createPool(url);
  const client = await pool.connect();
  try {
    const reprCatalog = readJson(REPR_PATH);
    await client.query('BEGIN');
    await publishRepresentations(client, reprCatalog.representations);
    const chapterFiles = listChapterFiles();
    if (!chapterFiles.length) throw new Error('No physics chapter JSON files found');
    for (const file of chapterFiles) {
      await publishChapter(client, readJson(file));
    }
    await client.query('COMMIT');
    console.log('Physics ontology published to Supabase KB.');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
