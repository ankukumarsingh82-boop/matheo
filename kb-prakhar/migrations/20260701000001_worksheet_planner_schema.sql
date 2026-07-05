-- KB_prakhar worksheet planner schema (apply directly to KB_prakhar Postgres)
-- Assumes existing tables: documents, chapters, questions

-- 1a. Extend questions with planner fields
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS primary_concept   TEXT,
  ADD COLUMN IF NOT EXISTS reasoning_graph   TEXT,
  ADD COLUMN IF NOT EXISTS duplicate_cluster INTEGER,
  ADD COLUMN IF NOT EXISTS quality_score     NUMERIC(5,4);

UPDATE questions
SET quality_score = COALESCE(efficacy_score, confidence)
WHERE quality_score IS NULL;

-- Backfill primary_concept from first concept (adjust if concepts is jsonb array)
UPDATE questions
SET primary_concept = COALESCE(
  primary_concept,
  CASE
    WHEN concepts IS NOT NULL AND jsonb_typeof(concepts::jsonb) = 'array'
      THEN concepts::jsonb ->> 0
    WHEN concepts IS NOT NULL AND pg_typeof(concepts)::text = 'text[]'
      THEN (concepts::text[])[1]
    ELSE NULL
  END
)
WHERE primary_concept IS NULL;

CREATE INDEX IF NOT EXISTS idx_q_primary_concept ON questions(primary_concept);
CREATE INDEX IF NOT EXISTS idx_q_reasoning_graph ON questions(reasoning_graph);
CREATE INDEX IF NOT EXISTS idx_q_duplicate_cluster ON questions(duplicate_cluster);
CREATE INDEX IF NOT EXISTS idx_q_quality_score ON questions(quality_score DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_q_type_difficulty ON questions(question_type, difficulty);
CREATE INDEX IF NOT EXISTS idx_q_document_chapter ON questions(document_id, chapter_number);

-- 1b. Optional expert concept weights per chapter
CREATE TABLE IF NOT EXISTS chapter_concept_blueprints (
  id             SERIAL PRIMARY KEY,
  document_id    TEXT NOT NULL,
  chapter_number INTEGER NOT NULL,
  concept        TEXT NOT NULL,
  weight         NUMERIC(6,4) NOT NULL DEFAULT 1.0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (document_id, chapter_number, concept)
);

CREATE INDEX IF NOT EXISTS idx_ccb_document_chapter
  ON chapter_concept_blueprints(document_id, chapter_number);
