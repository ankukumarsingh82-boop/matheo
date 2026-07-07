-- Quick Generate only: canonical NCERT chapters + multi-PDF source mappings.
-- Apply to KB Postgres (KB_DATABASE_URL). Not used by Matheo main DB.

CREATE TABLE IF NOT EXISTS quick_canonical_chapters (
  id                 TEXT PRIMARY KEY,
  class_level        TEXT NOT NULL,
  subject            TEXT NOT NULL,
  chapter_number     INTEGER NOT NULL CHECK (chapter_number > 0),
  title              TEXT NOT NULL,
  board              TEXT NOT NULL DEFAULT 'NCERT',
  book_label         TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (class_level, subject, chapter_number)
);

CREATE TABLE IF NOT EXISTS quick_chapter_source_mappings (
  id                     SERIAL PRIMARY KEY,
  canonical_chapter_id   TEXT NOT NULL REFERENCES quick_canonical_chapters(id) ON DELETE CASCADE,
  document_id            UUID NOT NULL,
  source_chapter_number  INTEGER NOT NULL CHECK (source_chapter_number > 0),
  source_label           TEXT,
  weight                 NUMERIC(6,4) NOT NULL DEFAULT 1.0,
  sort_order             INTEGER NOT NULL DEFAULT 0,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (canonical_chapter_id, document_id, source_chapter_number)
);

CREATE INDEX IF NOT EXISTS idx_qcc_class_subject
  ON quick_canonical_chapters(class_level, subject, chapter_number);

CREATE INDEX IF NOT EXISTS idx_qcsm_canonical
  ON quick_chapter_source_mappings(canonical_chapter_id);

CREATE INDEX IF NOT EXISTS idx_qcsm_document_chapter
  ON quick_chapter_source_mappings(document_id, source_chapter_number);

-- Class 8 NCERT Ganita Prakash (Part I + Part II)
-- Part I: d741cf97-329a-4289-b108-1d82f0d50ad0 (chapters 1–7)
-- Part II: f6ab84d0-f4f6-4c11-8c30-9529e3a436fc (book chapters 1–5, 7 → NCERT 8–13)

INSERT INTO quick_canonical_chapters (id, class_level, subject, chapter_number, title, board, book_label)
VALUES
  ('class8_mathematics_01', 'class_08', 'mathematics',  1, 'A Square and A Cube', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_02', 'class_08', 'mathematics',  2, 'Power Play', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_03', 'class_08', 'mathematics',  3, 'A Story of Numbers', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_04', 'class_08', 'mathematics',  4, 'Quadrilaterals', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_05', 'class_08', 'mathematics',  5, 'Number Play', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_06', 'class_08', 'mathematics',  6, 'We Distribute, Yet Things Multiply', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_07', 'class_08', 'mathematics',  7, 'Proportional Reasoning–1', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_08', 'class_08', 'mathematics',  8, 'Fractions in Disguise', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_09', 'class_08', 'mathematics',  9, 'The Baudhāyana-Pythagoras Theorem', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_10', 'class_08', 'mathematics', 10, 'Proportional Reasoning–2', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_11', 'class_08', 'mathematics', 11, 'Exploring Some Geometric Themes', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_12', 'class_08', 'mathematics', 12, 'Tales by Dots and Lines', 'NCERT', 'Ganita Prakash'),
  ('class8_mathematics_13', 'class_08', 'mathematics', 13, 'Area', 'NCERT', 'Ganita Prakash')
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  book_label = EXCLUDED.book_label,
  updated_at = NOW();

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order)
VALUES
  ('class8_mathematics_01', 'd741cf97-329a-4289-b108-1d82f0d50ad0', 1, 'Part I', 1),
  ('class8_mathematics_02', 'd741cf97-329a-4289-b108-1d82f0d50ad0', 2, 'Part I', 1),
  ('class8_mathematics_03', 'd741cf97-329a-4289-b108-1d82f0d50ad0', 3, 'Part I', 1),
  ('class8_mathematics_04', 'd741cf97-329a-4289-b108-1d82f0d50ad0', 4, 'Part I', 1),
  ('class8_mathematics_05', 'd741cf97-329a-4289-b108-1d82f0d50ad0', 5, 'Part I', 1),
  ('class8_mathematics_06', 'd741cf97-329a-4289-b108-1d82f0d50ad0', 6, 'Part I', 1),
  ('class8_mathematics_07', 'd741cf97-329a-4289-b108-1d82f0d50ad0', 7, 'Part I', 1),
  ('class8_mathematics_08', 'f6ab84d0-f4f6-4c11-8c30-9529e3a436fc', 1, 'Part II', 1),
  ('class8_mathematics_09', 'f6ab84d0-f4f6-4c11-8c30-9529e3a436fc', 2, 'Part II', 1),
  ('class8_mathematics_10', 'f6ab84d0-f4f6-4c11-8c30-9529e3a436fc', 3, 'Part II', 1),
  ('class8_mathematics_11', 'f6ab84d0-f4f6-4c11-8c30-9529e3a436fc', 4, 'Part II', 1),
  ('class8_mathematics_12', 'f6ab84d0-f4f6-4c11-8c30-9529e3a436fc', 5, 'Part II', 1),
  ('class8_mathematics_13', 'f6ab84d0-f4f6-4c11-8c30-9529e3a436fc', 7, 'Part II', 1)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order;
