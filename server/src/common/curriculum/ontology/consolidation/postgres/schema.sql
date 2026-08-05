-- Vedora curriculum ontology + evidence schema (Phase 1 seeds)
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
