-- Quick Generate / Custom selection: Class 12 NCERT chapters.
-- Apply to production KB Postgres (KB_DATABASE_URL / Supabase) only.
--
-- worksheet_simple documents are sort_order 0 (first priority).
-- RD Sharma PDFs use weight 1.0; exercise PDFs use weight 0.9 so RD lists first.
-- Older NCERT chapter PDFs for those chapters are sort_order 1.
-- Those PDFs store questions at source_chapter_number = 1 (one PDF per chapter).
-- Chapters 4, 7, 10, 12, 13 keep the existing NCERT PDFs as sort_order 0.
--
-- Note: 28df9d35-5a40-413a-a764-0aa9fea5340d (RD sharma ch 17.pdf) is mapped as
-- NCERT chapter 6 because persisted questions use chapter 6 / Application of Derivatives.

-- ── A. Canonical NCERT chapters 1–13 ─────────────────────────────────────────

INSERT INTO quick_canonical_chapters (id, class_level, subject, chapter_number, title, board, book_label)
VALUES
  ('class12_mathematics_01', 'class_12', 'mathematics',  1, 'Relations and Functions', 'NCERT', 'NCERT'),
  ('class12_mathematics_02', 'class_12', 'mathematics',  2, 'Inverse Trigonometric Functions', 'NCERT', 'NCERT'),
  ('class12_mathematics_03', 'class_12', 'mathematics',  3, 'Matrices', 'NCERT', 'NCERT'),
  ('class12_mathematics_04', 'class_12', 'mathematics',  4, 'Determinants', 'NCERT', 'NCERT'),
  ('class12_mathematics_05', 'class_12', 'mathematics',  5, 'Continuity and Differentiability', 'NCERT', 'NCERT'),
  ('class12_mathematics_06', 'class_12', 'mathematics',  6, 'Application of Derivatives', 'NCERT', 'NCERT'),
  ('class12_mathematics_07', 'class_12', 'mathematics',  7, 'Integrals', 'NCERT', 'NCERT'),
  ('class12_mathematics_08', 'class_12', 'mathematics',  8, 'Application of Integrals', 'NCERT', 'NCERT'),
  ('class12_mathematics_09', 'class_12', 'mathematics',  9, 'Differential Equations', 'NCERT', 'NCERT'),
  ('class12_mathematics_10', 'class_12', 'mathematics', 10, 'Vector Algebra', 'NCERT', 'NCERT'),
  ('class12_mathematics_11', 'class_12', 'mathematics', 11, 'Three Dimensional Geometry', 'NCERT', 'NCERT'),
  ('class12_mathematics_12', 'class_12', 'mathematics', 12, 'Linear Programming', 'NCERT', 'NCERT'),
  ('class12_mathematics_13', 'class_12', 'mathematics', 13, 'Probability', 'NCERT', 'NCERT')
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  book_label = EXCLUDED.book_label,
  class_level = EXCLUDED.class_level,
  subject = EXCLUDED.subject,
  chapter_number = EXCLUDED.chapter_number,
  updated_at = NOW();

DELETE FROM quick_chapter_source_mappings
WHERE canonical_chapter_id LIKE 'class12_mathematics_%';

-- ── B. worksheet_simple ingest as sort_order 0 ───────────────────────────────

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  -- Ch 1 Relations and Functions
  ('class12_mathematics_01', 'dec8e63c-3b76-4f16-b121-b769102c6776', 1, 'worksheet_simple RD Sharma ch 2', 0, 1.0),
  ('class12_mathematics_01', 'ce884906-bee6-41fc-b9cf-a8ec33a5c4d6', 1, 'worksheet_simple RD Sharma ch 3', 0, 1.0),
  -- Ch 2 Inverse Trigonometric Functions
  ('class12_mathematics_02', '77dba104-73c3-4338-8a7d-612e88678a80', 2, 'worksheet_simple RD Sharma ch 4', 0, 1.0),
  ('class12_mathematics_02', 'ca34a45a-8244-456c-85d3-ef8ecca71485', 2, 'worksheet_simple ITF_Ex', 0, 0.9),
  -- Ch 3 Matrices
  ('class12_mathematics_03', '5105e5cb-532c-40eb-ba00-767742f89144', 3, 'worksheet_simple RD Sharma ch 5', 0, 1.0),
  -- Ch 5 Continuity and Differentiability
  ('class12_mathematics_05', '7020ebdd-19d5-4b37-bc5d-6ef10027ea02', 5, 'worksheet_simple C_D_Ex', 0, 0.9),
  -- Ch 6 Application of Derivatives
  ('class12_mathematics_06', '77f84900-9f10-415d-a8f3-0c826bf6a810', 6, 'worksheet_simple RD Sharma ch 13', 0, 1.0),
  ('class12_mathematics_06', '28df9d35-5a40-413a-a764-0aa9fea5340d', 6, 'worksheet_simple RD Sharma ch 17 (persisted as AOD)', 0, 1.0),
  ('class12_mathematics_06', 'bcf9d853-a1ad-40f0-92d8-ba3cc70463c5', 6, 'worksheet_simple RD Sharma ch 18', 0, 1.0),
  ('class12_mathematics_06', 'c508fe49-4c76-4486-b96d-7e53cb96c7e4', 6, 'worksheet_simple AOD_Ex', 0, 0.9),
  -- Ch 8 Application of Integrals
  ('class12_mathematics_08', '508dd26d-e78e-48f8-9b24-613e2ebaa3d9', 8, 'worksheet_simple AOI_Ex', 0, 0.9),
  -- Ch 9 Differential Equations
  ('class12_mathematics_09', 'e4acc4d8-f998-4c56-a8bb-44d1760dad42', 9, 'worksheet_simple DE_Ex', 0, 0.9),
  -- Ch 11 Three Dimensional Geometry
  ('class12_mathematics_11', 'f85312d4-1b01-4589-98a9-12c5f3142003', 11, 'worksheet_simple RD Sharma ch 26', 0, 1.0),
  ('class12_mathematics_11', '9d7cf2d7-9780-4356-975b-44cacb9a52e7', 11, 'worksheet_simple RD Sharma ch 27', 0, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;

-- ── C. Existing NCERT chapter PDFs as sort_order 1 for mapped chapters ───────
-- These documents store every question at chapter_number = 1.

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class12_mathematics_01', 'df641377-7764-43a9-87a8-79f3264ec80e', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class12_mathematics_02', '6193965c-42bf-4573-9a58-5c39b0cc13c9', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class12_mathematics_03', '5de246a7-d87c-4e7e-a8a7-12f279e5266d', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class12_mathematics_05', '48b85369-fa71-4c3b-b345-a9c42e49f427', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class12_mathematics_06', '21971792-631c-4032-a45a-112d3721fc07', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class12_mathematics_08', '7ff075e2-ae60-4bc8-abdf-bdc1392139d2', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class12_mathematics_09', '32b40f7f-e61c-4bfa-9a3a-895d5e02110a', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class12_mathematics_11', '6e70dee4-7aaa-4026-88c9-b67d15aab405', 1, 'NCERT chapter PDF', 1, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;

-- ── D. Unmapped chapters 4, 7, 10, 12, 13: keep existing NCERT PDFs ──────────

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class12_mathematics_04', '8c0f370d-3519-4634-8105-1d14dbdccd57', 1, 'NCERT chapter PDF', 0, 1.0),
  ('class12_mathematics_07', '25eab370-186b-4c5f-be6e-5c3dc1dc623d', 1, 'NCERT chapter PDF', 0, 1.0),
  ('class12_mathematics_10', '2d3deedd-260d-439d-8362-21f0735accac', 1, 'NCERT chapter PDF', 0, 1.0),
  ('class12_mathematics_12', '406b2634-7b27-4889-b3f1-022d1a0941ed', 1, 'NCERT chapter PDF', 0, 1.0),
  ('class12_mathematics_13', '2919f5d3-a4e4-40d1-aaf1-374a1e6cd854', 1, 'NCERT chapter PDF', 0, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;
