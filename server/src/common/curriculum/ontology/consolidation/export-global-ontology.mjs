#!/usr/bin/env node
/**
 * Vedora Phase 1 consolidation exporter.
 * Assigns append-only public IDs and writes CSV/JSON/SQL/Cypher seeds.
 *
 * Usage: node consolidation/export-global-ontology.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ONTOLOGY_ROOT = path.resolve(__dirname, '..');
const OUT = __dirname;
const SEEDS = path.join(OUT, 'seeds');
const PG = path.join(OUT, 'postgres');
const NEO = path.join(OUT, 'neo4j');

const BLOOM_BY_DIFFICULTY = {
  easy: 'Understand',
  medium: 'Apply',
  hard: 'Analyze',
};

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function writeCsv(filePath, headers, rows) {
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  }
  fs.writeFileSync(filePath, lines.join('\n') + '\n');
}

function nextId(prefix, used, width = 4) {
  let n = 1;
  while (used.has(`${prefix}${String(n).padStart(width, '0')}`)) n += 1;
  return `${prefix}${String(n).padStart(width, '0')}`;
}

function assignPublicIds(idMap, kind, semanticCodes, prefix) {
  if (!idMap[kind]) idMap[kind] = {};
  const reverse = new Map(
    Object.entries(idMap[kind]).map(([sem, pub]) => [pub, sem]),
  );
  const used = new Set(Object.values(idMap[kind]));
  for (const code of semanticCodes) {
    if (!idMap[kind][code]) {
      const pub = nextId(prefix, used);
      idMap[kind][code] = pub;
      used.add(pub);
      reverse.set(pub, code);
    }
  }
}

function main() {
  ensureDir(SEEDS);
  ensureDir(PG);
  ensureDir(NEO);

  const manifest = readJson(path.join(ONTOLOGY_ROOT, 'manifest.json'));
  const registry = readJson(path.join(ONTOLOGY_ROOT, 'global-registry.json'));
  if (!registry.learningOutcomes) registry.learningOutcomes = [];

  /** Prefer lower grades first so Class 10 IDs append after existing Class 11 map stably... 
   * Actually Class 11 IDs already exist — append Class 10 at end of assignment order
   * by sorting grade ascending would put C10 first and reshuffle NEW codes only for new entities.
   * Existing id-map entries are preserved (append-only). */
  const classOrder = Object.keys(manifest.classes).sort((a, b) => {
    const ga = manifest.classes[a].grade ?? 99;
    const gb = manifest.classes[b].grade ?? 99;
    return ga - gb;
  });
  const chapterMeta = [];
  for (const cls of classOrder) {
    for (const ch of manifest.classes[cls].chapters || []) {
      chapterMeta.push({ ...ch, ncertClass: cls, grade: manifest.classes[cls].grade });
    }
  }

  const chapters = chapterMeta.map((m) =>
    readJson(path.join(ONTOLOGY_ROOT, m.path)),
  );

  function chapterSkillWirings(cw) {
    if (cw.learningOutcomes?.length) {
      return cw.learningOutcomes.flatMap((lo) =>
        lo.skills.map((s) => ({ ...s, loCode: lo.loCode })),
      );
    }
    return (cw.skills || []).map((s) => ({ ...s }));
  }

  const idMapPath = path.join(OUT, 'id-map.json');
  const idMap = fs.existsSync(idMapPath)
    ? readJson(idMapPath)
    : {
        schemaVersion: 'vedora-id-map@1',
        notes:
          'Append-only. Never renumber or reuse public IDs. Semantic codes are the join keys to global-registry.json.',
        concepts: {},
        learningOutcomes: {},
        skills: {},
        misconceptions: {},
        strengths: {},
        indicators: {},
      };

  // --- Ordered semantic codes (stable assignment order) ---
  const conceptOrder = [];
  const skillOrder = [];
  const loOrder = [];
  const seenConcept = new Set();
  const seenSkill = new Set();
  const seenLo = new Set();

  for (const ch of chapters) {
    for (const cw of ch.concepts) {
      if (!seenConcept.has(cw.conceptCode)) {
        seenConcept.add(cw.conceptCode);
        conceptOrder.push(cw.conceptCode);
      }
      for (const lo of cw.learningOutcomes || []) {
        if (!seenLo.has(lo.loCode)) {
          seenLo.add(lo.loCode);
          loOrder.push(lo.loCode);
        }
      }
      for (const sw of chapterSkillWirings(cw)) {
        if (!seenSkill.has(sw.skillCode)) {
          seenSkill.add(sw.skillCode);
          skillOrder.push(sw.skillCode);
        }
      }
    }
  }
  for (const c of registry.concepts) {
    if (!seenConcept.has(c.code)) conceptOrder.push(c.code);
  }
  for (const lo of registry.learningOutcomes || []) {
    if (!seenLo.has(lo.code)) {
      seenLo.add(lo.code);
      loOrder.push(lo.code);
    }
  }
  for (const s of registry.skills) {
    if (!seenSkill.has(s.code)) skillOrder.push(s.code);
  }

  const chapterOrderCodes = chapterMeta.map((c) => c.chapterCode);
  const miscOrder = [...registry.misconceptions]
    .sort((a, b) => {
      const ai = chapterOrderCodes.indexOf(a.firstSeenInChapterCodes?.[0] || '');
      const bi = chapterOrderCodes.indexOf(b.firstSeenInChapterCodes?.[0] || '');
      const aIdx = ai < 0 ? 999 : ai;
      const bIdx = bi < 0 ? 999 : bi;
      if (aIdx !== bIdx) return aIdx - bIdx;
      return a.code.localeCompare(b.code);
    })
    .map((m) => m.code);

  const strOrder = [...registry.strengths]
    .sort((a, b) => {
      const ai = chapterOrderCodes.indexOf(a.firstSeenInChapterCodes?.[0] || '');
      const bi = chapterOrderCodes.indexOf(b.firstSeenInChapterCodes?.[0] || '');
      const aIdx = ai < 0 ? 999 : ai;
      const bIdx = bi < 0 ? 999 : bi;
      if (aIdx !== bIdx) return aIdx - bIdx;
      return a.code.localeCompare(b.code);
    })
    .map((s) => s.code);

  const indOrder = registry.indicators.map((i) => i.code);

  const loByCode = new Map((registry.learningOutcomes || []).map((l) => [l.code, l]));
  const loSemanticBySkill = {};
  for (const sk of registry.skills) {
    if (sk.loCode) {
      loSemanticBySkill[sk.code] = sk.loCode;
      if (!seenLo.has(sk.loCode)) {
        seenLo.add(sk.loCode);
        loOrder.push(sk.loCode);
      }
    } else {
      const synth = `LO_${sk.code.replace(/^SKL_/, '')}`;
      loSemanticBySkill[sk.code] = synth;
      if (!seenLo.has(synth)) {
        seenLo.add(synth);
        loOrder.push(synth);
      }
    }
  }

  assignPublicIds(idMap, 'concepts', conceptOrder, 'C');
  assignPublicIds(idMap, 'learningOutcomes', loOrder, 'LO');
  assignPublicIds(idMap, 'skills', skillOrder, 'S');
  assignPublicIds(idMap, 'misconceptions', miscOrder, 'M');
  assignPublicIds(idMap, 'strengths', strOrder, 'ST');
  assignPublicIds(idMap, 'indicators', indOrder, 'I');

  idMap.updatedAt = new Date().toISOString().slice(0, 10);
  idMap.counts = {
    concepts: Object.keys(idMap.concepts).length,
    learningOutcomes: Object.keys(idMap.learningOutcomes).length,
    skills: Object.keys(idMap.skills).length,
    misconceptions: Object.keys(idMap.misconceptions).length,
    strengths: Object.keys(idMap.strengths).length,
    indicators: Object.keys(idMap.indicators).length,
  };
  fs.writeFileSync(idMapPath, JSON.stringify(idMap, null, 2) + '\n');

  const byCode = (arr) => new Map(arr.map((x) => [x.code, x]));
  const conceptsBy = byCode(registry.concepts);
  const skillsBy = byCode(registry.skills);
  const miscBy = byCode(registry.misconceptions);
  const strBy = byCode(registry.strengths);
  const indBy = byCode(registry.indicators);

  // Chapter concept weights + skill wiring (union across chapters)
  const chapterConceptRows = [];
  const skillMiscRows = [];
  const skillStrRows = [];
  const miscPair = new Set();
  const strPair = new Set();

  for (const ch of chapters) {
    for (const cw of ch.concepts) {
      chapterConceptRows.push({
        chapter_code: ch.chapterCode,
        concept_code: cw.conceptCode,
        concept_id: idMap.concepts[cw.conceptCode],
        importance_weight: cw.chapterWeight,
      });
      for (const sw of chapterSkillWirings(cw)) {
        for (const m of sw.misconceptionCodes) {
          const k = `${sw.skillCode}||${m}`;
          if (miscPair.has(k)) continue;
          miscPair.add(k);
          skillMiscRows.push({
            skill_code: sw.skillCode,
            skill_id: idMap.skills[sw.skillCode],
            misconception_code: m,
            misconception_id: idMap.misconceptions[m],
          });
        }
        for (const s of sw.strengthCodes) {
          const k = `${sw.skillCode}||${s}`;
          if (strPair.has(k)) continue;
          strPair.add(k);
          skillStrRows.push({
            skill_code: sw.skillCode,
            skill_id: idMap.skills[sw.skillCode],
            strength_code: s,
            strength_id: idMap.strengths[s],
          });
        }
      }
    }
  }

  const chapterRows = chapters.map((ch, i) => ({
    chapter_code: ch.chapterCode,
    title_en: ch.titleEn,
    grade: ch.grade,
    ncert_class: ch.ncertClass,
    sort_order: i + 1,
    cognitive_load: ch.cognitiveLoad,
    estimated_min: ch.estimatedMin,
    big_idea_en: ch.bigIdeaEn,
    status: 'active',
  }));

  const gradeByChapter = new Map(chapters.map((ch) => [ch.chapterCode, ch.grade]));

  const conceptRows = conceptOrder.map((code) => {
    const c = conceptsBy.get(code);
    const weightRow = chapterConceptRows.find((r) => r.concept_code === code);
    const chapterCode = c?.primaryChapterCode || '';
    return {
      concept_id: idMap.concepts[code],
      concept_code: code,
      concept_name: c?.label || code,
      description: c?.description || '',
      chapter_code: chapterCode,
      grade: gradeByChapter.get(chapterCode) ?? '',
      difficulty: c?.difficulty || 'medium',
      importance_weight: weightRow?.importance_weight ?? '',
      bloom_level: BLOOM_BY_DIFFICULTY[c?.difficulty || 'medium'],
      status: c?.status || 'active',
      aliases: (c?.aliases || []).join('|'),
    };
  });

  // One row per LO (explicit registry LO or synthesized)
  const loRows = loOrder.map((loCode) => {
    const explicit = loByCode.get(loCode);
    if (explicit) {
      return {
        lo_id: idMap.learningOutcomes[loCode],
        lo_code: loCode,
        concept_id: idMap.concepts[explicit.conceptCode],
        concept_code: explicit.conceptCode,
        lo_statement: explicit.statement || explicit.label,
        bloom_level:
          explicit.bloomLevel ||
          BLOOM_BY_DIFFICULTY[conceptsBy.get(explicit.conceptCode)?.difficulty || 'medium'],
        status: explicit.status || 'active',
      };
    }
    const sampleSkill = skillOrder.find((sc) => loSemanticBySkill[sc] === loCode);
    const sk = skillsBy.get(sampleSkill);
    return {
      lo_id: idMap.learningOutcomes[loCode],
      lo_code: loCode,
      concept_id: idMap.concepts[sk.conceptCode],
      concept_code: sk.conceptCode,
      lo_statement: sk.learningOutcome,
      bloom_level: BLOOM_BY_DIFFICULTY[conceptsBy.get(sk.conceptCode)?.difficulty || 'medium'],
      status: 'active',
    };
  });

  const skillRows = skillOrder.map((skillCode) => {
    const sk = skillsBy.get(skillCode);
    const loCode = loSemanticBySkill[skillCode];
    const concept = conceptsBy.get(sk.conceptCode);
    return {
      skill_id: idMap.skills[skillCode],
      skill_code: skillCode,
      skill_name: sk.label,
      lo_id: idMap.learningOutcomes[loCode],
      lo_code: loCode,
      concept_id: idMap.concepts[sk.conceptCode],
      concept_code: sk.conceptCode,
      difficulty: concept?.difficulty || 'medium',
      learning_outcome_text: sk.learningOutcome,
      status: sk.status || 'active',
    };
  });

  const miscRows = miscOrder.map((code) => {
    const m = miscBy.get(code);
    return {
      misconception_id: idMap.misconceptions[code],
      misconception_code: code,
      label: m.label,
      description: m.description,
      severity_default: m.severityDefault,
      maps_to_error_code: m.mapsToErrorCode,
      source: m.source,
      aliases: (m.aliases || []).join('|'),
      embedding_text: m.embeddingText,
      first_seen_chapters: (m.firstSeenInChapterCodes || []).join('|'),
      status: m.status,
    };
  });

  const strengthRows = strOrder.map((code) => {
    const s = strBy.get(code);
    return {
      strength_id: idMap.strengths[code],
      strength_code: code,
      label: s.label,
      description: s.description,
      aliases: (s.aliases || []).join('|'),
      embedding_text: s.embeddingText,
      first_seen_chapters: (s.firstSeenInChapterCodes || []).join('|'),
      status: s.status,
    };
  });

  const indicatorRows = indOrder.map((code) => {
    const i = indBy.get(code);
    return {
      indicator_id: idMap.indicators[code],
      indicator_code: code,
      label: i.label,
      description: i.description,
      evidence_hints: (i.evidenceHints || []).join('|'),
      cross_chapter: i.crossChapter ? 'true' : 'false',
      status: i.status,
    };
  });

  // Prerequisites
  const conceptPrereqRows = [];
  const chapterPrereqRows = [];
  const prereqSeen = new Set();
  for (const ch of chapters) {
    for (const pc of ch.prerequisiteChapterCodes || []) {
      const k = `${pc}->${ch.chapterCode}`;
      if (!prereqSeen.has(k)) {
        prereqSeen.add(k);
        chapterPrereqRows.push({
          from_chapter_code: pc,
          to_chapter_code: ch.chapterCode,
          relation: 'PREREQUISITE_OF',
        });
      }
    }
    for (const cc of ch.prerequisiteConceptCodes || []) {
      for (const cw of ch.concepts) {
        const k = `${cc}->${cw.conceptCode}`;
        if (prereqSeen.has(`c:${k}`)) continue;
        prereqSeen.add(`c:${k}`);
        conceptPrereqRows.push({
          from_concept_code: cc,
          from_concept_id: idMap.concepts[cc],
          to_concept_code: cw.conceptCode,
          to_concept_id: idMap.concepts[cw.conceptCode],
          relation: 'PREREQUISITE_OF',
          via_chapter_code: ch.chapterCode,
        });
      }
    }
  }

  // Indicator wiring
  const chapterIndicatorRows = [];
  for (const ch of chapters) {
    for (const ind of ch.indicatorCodes || []) {
      chapterIndicatorRows.push({
        chapter_code: ch.chapterCode,
        indicator_code: ind,
        indicator_id: idMap.indicators[ind],
      });
    }
  }

  // Write CSVs
  writeCsv(
    path.join(SEEDS, 'chapters.csv'),
    [
      'chapter_code',
      'title_en',
      'grade',
      'ncert_class',
      'sort_order',
      'cognitive_load',
      'estimated_min',
      'big_idea_en',
      'status',
    ],
    chapterRows,
  );
  writeCsv(
    path.join(SEEDS, 'concepts.csv'),
    [
      'concept_id',
      'concept_code',
      'concept_name',
      'description',
      'chapter_code',
      'grade',
      'difficulty',
      'importance_weight',
      'bloom_level',
      'status',
      'aliases',
    ],
    conceptRows,
  );
  writeCsv(
    path.join(SEEDS, 'learning_outcomes.csv'),
    [
      'lo_id',
      'lo_code',
      'concept_id',
      'concept_code',
      'lo_statement',
      'bloom_level',
      'status',
    ],
    loRows,
  );
  writeCsv(
    path.join(SEEDS, 'skills.csv'),
    [
      'skill_id',
      'skill_code',
      'skill_name',
      'lo_id',
      'lo_code',
      'concept_id',
      'concept_code',
      'difficulty',
      'learning_outcome_text',
      'status',
    ],
    skillRows,
  );
  writeCsv(
    path.join(SEEDS, 'misconceptions.csv'),
    [
      'misconception_id',
      'misconception_code',
      'label',
      'description',
      'severity_default',
      'maps_to_error_code',
      'source',
      'aliases',
      'embedding_text',
      'first_seen_chapters',
      'status',
    ],
    miscRows,
  );
  writeCsv(
    path.join(SEEDS, 'strengths.csv'),
    [
      'strength_id',
      'strength_code',
      'label',
      'description',
      'aliases',
      'embedding_text',
      'first_seen_chapters',
      'status',
    ],
    strengthRows,
  );
  writeCsv(
    path.join(SEEDS, 'indicators.csv'),
    [
      'indicator_id',
      'indicator_code',
      'label',
      'description',
      'evidence_hints',
      'cross_chapter',
      'status',
    ],
    indicatorRows,
  );
  writeCsv(
    path.join(SEEDS, 'chapter_concepts.csv'),
    ['chapter_code', 'concept_code', 'concept_id', 'importance_weight'],
    chapterConceptRows,
  );
  writeCsv(
    path.join(SEEDS, 'skill_misconceptions.csv'),
    ['skill_code', 'skill_id', 'misconception_code', 'misconception_id'],
    skillMiscRows,
  );
  writeCsv(
    path.join(SEEDS, 'skill_strengths.csv'),
    ['skill_code', 'skill_id', 'strength_code', 'strength_id'],
    skillStrRows,
  );
  writeCsv(
    path.join(SEEDS, 'concept_prerequisites.csv'),
    [
      'from_concept_code',
      'from_concept_id',
      'to_concept_code',
      'to_concept_id',
      'relation',
      'via_chapter_code',
    ],
    conceptPrereqRows,
  );
  writeCsv(
    path.join(SEEDS, 'chapter_prerequisites.csv'),
    ['from_chapter_code', 'to_chapter_code', 'relation'],
    chapterPrereqRows,
  );
  writeCsv(
    path.join(SEEDS, 'chapter_indicators.csv'),
    ['chapter_code', 'indicator_code', 'indicator_id'],
    chapterIndicatorRows,
  );

  // Empty question mapping templates
  writeCsv(
    path.join(SEEDS, 'question_concept_mapping.csv'),
    ['question_id', 'concept_id', 'concept_code', 'weight', 'notes'],
    [],
  );
  writeCsv(
    path.join(SEEDS, 'question_skill_mapping.csv'),
    ['question_id', 'skill_id', 'skill_code', 'weight', 'notes'],
    [],
  );

  // libraries.json — single JSON catalog
  const libraries = {
    schemaVersion: 'vedora-global-libraries@1',
    generatedAt: new Date().toISOString(),
    grades: [...new Set(chapterRows.map((c) => c.grade))].sort((a, b) => a - b),
    idMapRef: 'consolidation/id-map.json',
    counts: {
      chapters: chapterRows.length,
      concepts: conceptRows.length,
      learningOutcomes: loRows.length,
      skills: skillRows.length,
      misconceptions: miscRows.length,
      strengths: strengthRows.length,
      indicators: indicatorRows.length,
      skillMisconceptionEdges: skillMiscRows.length,
      skillStrengthEdges: skillStrRows.length,
      conceptPrerequisiteEdges: conceptPrereqRows.length,
      chapterPrerequisiteEdges: chapterPrereqRows.length,
    },
    hierarchy:
      'Chapter → Concept → LearningOutcome → Skill ↔ Misconception|Strength',
  };
  fs.writeFileSync(
    path.join(SEEDS, 'libraries.meta.json'),
    JSON.stringify(libraries, null, 2) + '\n',
  );

  // Postgres DDL
  const ddl = `-- Vedora curriculum ontology + evidence schema (Phase 1 seeds)
-- Load CSVs from consolidation/seeds/ after creating tables.
-- Student tables are stubs for Phase 5–8; do not confuse with runtime Prisma models yet.

CREATE TABLE IF NOT EXISTS ontology_chapters (
  chapter_code TEXT PRIMARY KEY,
  title_en TEXT NOT NULL,
  grade INT NOT NULL,
  ncert_class TEXT NOT NULL,
  sort_order INT NOT NULL,
  cognitive_load INT,
  estimated_min INT,
  big_idea_en TEXT,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS ontology_concepts (
  concept_id TEXT PRIMARY KEY,          -- C0001
  concept_code TEXT UNIQUE NOT NULL,    -- CON_*
  concept_name TEXT NOT NULL,
  description TEXT,
  chapter_code TEXT REFERENCES ontology_chapters(chapter_code),
  grade INT,
  difficulty TEXT,
  importance_weight DOUBLE PRECISION,
  bloom_level TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  aliases TEXT
);

CREATE TABLE IF NOT EXISTS ontology_learning_outcomes (
  lo_id TEXT PRIMARY KEY,               -- LO0001
  lo_code TEXT UNIQUE NOT NULL,
  concept_id TEXT NOT NULL REFERENCES ontology_concepts(concept_id),
  concept_code TEXT NOT NULL,
  lo_statement TEXT NOT NULL,
  bloom_level TEXT,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS ontology_skills (
  skill_id TEXT PRIMARY KEY,            -- S0001
  skill_code TEXT UNIQUE NOT NULL,      -- SKL_*
  skill_name TEXT NOT NULL,
  lo_id TEXT NOT NULL REFERENCES ontology_learning_outcomes(lo_id),
  lo_code TEXT NOT NULL,
  concept_id TEXT NOT NULL REFERENCES ontology_concepts(concept_id),
  concept_code TEXT NOT NULL,
  difficulty TEXT,
  learning_outcome_text TEXT,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS ontology_misconceptions (
  misconception_id TEXT PRIMARY KEY,    -- M0001
  misconception_code TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  severity_default TEXT,
  maps_to_error_code TEXT,
  source TEXT,
  aliases TEXT,
  embedding_text TEXT,
  first_seen_chapters TEXT,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS ontology_strengths (
  strength_id TEXT PRIMARY KEY,         -- ST0001
  strength_code TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  aliases TEXT,
  embedding_text TEXT,
  first_seen_chapters TEXT,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS ontology_indicators (
  indicator_id TEXT PRIMARY KEY,
  indicator_code TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  evidence_hints TEXT,
  cross_chapter BOOLEAN DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS ontology_chapter_concepts (
  chapter_code TEXT REFERENCES ontology_chapters(chapter_code),
  concept_id TEXT REFERENCES ontology_concepts(concept_id),
  concept_code TEXT NOT NULL,
  importance_weight DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (chapter_code, concept_id)
);

CREATE TABLE IF NOT EXISTS ontology_skill_misconceptions (
  skill_id TEXT REFERENCES ontology_skills(skill_id),
  misconception_id TEXT REFERENCES ontology_misconceptions(misconception_id),
  PRIMARY KEY (skill_id, misconception_id)
);

CREATE TABLE IF NOT EXISTS ontology_skill_strengths (
  skill_id TEXT REFERENCES ontology_skills(skill_id),
  strength_id TEXT REFERENCES ontology_strengths(strength_id),
  PRIMARY KEY (skill_id, strength_id)
);

CREATE TABLE IF NOT EXISTS ontology_concept_prerequisites (
  from_concept_id TEXT REFERENCES ontology_concepts(concept_id),
  to_concept_id TEXT REFERENCES ontology_concepts(concept_id),
  relation TEXT NOT NULL DEFAULT 'PREREQUISITE_OF',
  via_chapter_code TEXT,
  PRIMARY KEY (from_concept_id, to_concept_id, relation)
);

CREATE TABLE IF NOT EXISTS ontology_chapter_prerequisites (
  from_chapter_code TEXT REFERENCES ontology_chapters(chapter_code),
  to_chapter_code TEXT REFERENCES ontology_chapters(chapter_code),
  relation TEXT NOT NULL DEFAULT 'PREREQUISITE_OF',
  PRIMARY KEY (from_chapter_code, to_chapter_code, relation)
);

-- Question tagging (populated later)
CREATE TABLE IF NOT EXISTS ontology_question_concepts (
  question_id TEXT NOT NULL,
  concept_id TEXT NOT NULL REFERENCES ontology_concepts(concept_id),
  weight DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  notes TEXT,
  PRIMARY KEY (question_id, concept_id)
);

CREATE TABLE IF NOT EXISTS ontology_question_skills (
  question_id TEXT NOT NULL,
  skill_id TEXT NOT NULL REFERENCES ontology_skills(skill_id),
  weight DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  notes TEXT,
  PRIMARY KEY (question_id, skill_id)
);

-- Evidence / mastery stubs (Phase 5–8; align with Prisma later)
CREATE TABLE IF NOT EXISTS student_concept_mastery (
  user_id TEXT NOT NULL,
  concept_id TEXT NOT NULL REFERENCES ontology_concepts(concept_id),
  mastery DOUBLE PRECISION NOT NULL DEFAULT 0,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0,
  evidence_count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, concept_id)
);

CREATE TABLE IF NOT EXISTS student_skill_mastery (
  user_id TEXT NOT NULL,
  skill_id TEXT NOT NULL REFERENCES ontology_skills(skill_id),
  mastery DOUBLE PRECISION NOT NULL DEFAULT 0,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0,
  evidence_count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, skill_id)
);

CREATE TABLE IF NOT EXISTS student_lo_mastery (
  user_id TEXT NOT NULL,
  lo_id TEXT NOT NULL REFERENCES ontology_learning_outcomes(lo_id),
  mastery DOUBLE PRECISION NOT NULL DEFAULT 0,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0,
  evidence_count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lo_id)
);

CREATE TABLE IF NOT EXISTS student_ontology_evidence (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  question_id TEXT,
  attempt_id TEXT,
  concept_id TEXT REFERENCES ontology_concepts(concept_id),
  lo_id TEXT REFERENCES ontology_learning_outcomes(lo_id),
  skill_id TEXT REFERENCES ontology_skills(skill_id),
  misconception_id TEXT REFERENCES ontology_misconceptions(misconception_id),
  strength_id TEXT REFERENCES ontology_strengths(strength_id),
  polarity TEXT NOT NULL CHECK (polarity IN ('support','refute')),
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_soe_user_created ON student_ontology_evidence(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_soe_skill ON student_ontology_evidence(skill_id);
CREATE INDEX IF NOT EXISTS idx_soe_misc ON student_ontology_evidence(misconception_id);
`;
  fs.writeFileSync(path.join(PG, 'schema.sql'), ddl);

  const loadNotes = `# Load order (psql)

\`\`\`bash
psql "$DATABASE_URL" -f consolidation/postgres/schema.sql
# Then \\copy each CSV into the matching table (headers match columns).
\`\`\`

Suggested order: chapters → concepts → learning_outcomes → skills → misconceptions → strengths → indicators → junction tables → prerequisites.
`;
  fs.writeFileSync(path.join(PG, 'LOAD.md'), loadNotes);

  // Neo4j scaffold
  const cypher = `// Vedora curriculum graph scaffold (Class 11)
// Import after loading public IDs from seeds. No student data in Neo4j.

// Constraints
CREATE CONSTRAINT concept_id IF NOT EXISTS FOR (c:Concept) REQUIRE c.conceptId IS UNIQUE;
CREATE CONSTRAINT skill_id IF NOT EXISTS FOR (s:Skill) REQUIRE s.skillId IS UNIQUE;
CREATE CONSTRAINT misc_id IF NOT EXISTS FOR (m:Misconception) REQUIRE m.misconceptionId IS UNIQUE;
CREATE CONSTRAINT lo_id IF NOT EXISTS FOR (l:LearningOutcome) REQUIRE l.loId IS UNIQUE;
CREATE CONSTRAINT chapter_code IF NOT EXISTS FOR (ch:Chapter) REQUIRE ch.chapterCode IS UNIQUE;

// Example pattern (load via neo4j-admin or LOAD CSV):
// LOAD CSV WITH HEADERS FROM 'file:///concepts.csv' AS row
// MERGE (c:Concept {conceptId: row.concept_id})
// SET c.code = row.concept_code, c.name = row.concept_name, c.bloom = row.bloom_level;

// Relationships:
// (Chapter)-[:CONTAINS {weight}]->(Concept)
// (Concept)-[:HAS_OUTCOME]->(LearningOutcome)
// (LearningOutcome)-[:HAS_SKILL]->(Skill)
// (Skill)-[:CAUSES]->(Misconception)
// (Skill)-[:BUILDS]->(Strength)
// (Concept)-[:PREREQUISITE_OF]->(Concept)
// (Chapter)-[:PREREQUISITE_OF]->(Chapter)
`;
  fs.writeFileSync(path.join(NEO, 'curriculum-graph.cypher'), cypher);

  // Update manifest consolidation status
  manifest.consolidation = {
    phase: 1,
    status: 'global_libraries_exported',
    path: 'consolidation/',
    idMap: 'consolidation/id-map.json',
    seeds: 'consolidation/seeds/',
    postgresSchema: 'consolidation/postgres/schema.sql',
    neo4jScaffold: 'consolidation/neo4j/curriculum-graph.cypher',
    learningOutcomes: 'explicit_LO_when_present_else_1to1_skill_synth',
    updatedAt: idMap.updatedAt,
  };
  if (manifest.classes.CLASS_11.ontologyStatus) {
    manifest.classes.CLASS_11.ontologyStatus.consolidationPhase = 1;
    manifest.classes.CLASS_11.ontologyStatus.globalIds = true;
  }
  fs.writeFileSync(
    path.join(ONTOLOGY_ROOT, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        counts: libraries.counts,
        sample: {
          firstConcept: conceptRows[0],
          firstLo: loRows[0],
          firstSkill: skillRows[0],
          firstMisc: miscRows[0],
        },
        outputs: {
          idMap: 'consolidation/id-map.json',
          seeds: 'consolidation/seeds/',
          postgres: 'consolidation/postgres/schema.sql',
          neo4j: 'consolidation/neo4j/curriculum-graph.cypher',
        },
      },
      null,
      2,
    ),
  );
}

main();
