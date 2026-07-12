-- Map 14 individual Class 8 Ganita Prakash chapter PDFs → canonical chapters.
-- Strategy: add alongside full-book + RS/RD mappings (sort_order 0 = individual PDF).
-- Apply to KB Postgres (KB_DATABASE_URL / Supabase).

-- Individual document IDs (verified live 2026-07-11)
-- Ch 1:  1e825e6a-cbd9-48f4-84b0-258e2c9a1041  (NCERT extract, chapter_number=1)
-- Ch 2:  4060798d-9813-4727-9221-f5aa27230c63  (NCERT extract, chapter_number=2)
-- Ch 3:  5c58b656-470f-4515-aa4a-d663893960d0  (worksheet)
-- Ch 4:  1c1827fe-379a-4bd0-95ad-a0350180ce02  (NCERT extract, chapter_number=4)
-- Ch 5:  95f23f67-895b-4dbd-adfd-412ac36ed387  (worksheet)
-- Ch 6:  7849c1a7-167d-4e9f-bf8a-0969a8faebec  (worksheet)
-- Ch 7:  5af616d3-f4d5-411b-899d-cd415fe4c18e  (worksheet)
-- Ch 8:  b5e50807-668b-419a-861b-478af5897edc  (worksheet)
-- Ch 9:  b06a8929-e1a8-44a5-a6da-3be21761baf4  (worksheet)
-- Ch 10: c5c21325-a92c-4b09-b0d8-f368c7983804  (worksheet)
-- Ch 11: c0fe161d-4e2b-40c6-8e1d-6406c0c3404e  (worksheet)
-- Ch 12: c84f2a29-0cbd-43bc-b2cc-f30a9bb8a773  (worksheet)
-- Ch 13: c6f4186e-3f1d-4982-8265-1be8e0264acb  (worksheet)
-- Ch 14: f486ffc6-3fa6-4939-8ed6-63bcc181a6e1  (worksheet)

-- ── A. Backfill chapter_number for worksheet ingests (NULL → 1) ───────────────

UPDATE questions q
SET
  chapter_number = 1,
  chapter_name = COALESCE(NULLIF(q.chapter_name, ''), c.title),
  updated_at = NOW()
FROM quick_canonical_chapters c
WHERE q.document_id IN (
  '5c58b656-470f-4515-aa4a-d663893960d0'::uuid,
  '95f23f67-895b-4dbd-adfd-412ac36ed387'::uuid,
  '7849c1a7-167d-4e9f-bf8a-0969a8faebec'::uuid,
  '5af616d3-f4d5-411b-899d-cd415fe4c18e'::uuid,
  'b5e50807-668b-419a-861b-478af5897edc'::uuid,
  'b06a8929-e1a8-44a5-a6da-3be21761baf4'::uuid,
  'c5c21325-a92c-4b09-b0d8-f368c7983804'::uuid,
  'c0fe161d-4e2b-40c6-8e1d-6406c0c3404e'::uuid,
  'c84f2a29-0cbd-43bc-b2cc-f30a9bb8a773'::uuid,
  'c6f4186e-3f1d-4982-8265-1be8e0264acb'::uuid,
  'f486ffc6-3fa6-4939-8ed6-63bcc181a6e1'::uuid
)
  AND q.chapter_number IS NULL
  AND q.parent_question_id IS NULL
  AND (q.status IS NULL OR q.status NOT IN ('rejected', 'deleted', 'archived'))
  AND c.id = CASE q.document_id
    WHEN '5c58b656-470f-4515-aa4a-d663893960d0'::uuid THEN 'class8_mathematics_03'
    WHEN '95f23f67-895b-4dbd-adfd-412ac36ed387'::uuid THEN 'class8_mathematics_05'
    WHEN '7849c1a7-167d-4e9f-bf8a-0969a8faebec'::uuid THEN 'class8_mathematics_06'
    WHEN '5af616d3-f4d5-411b-899d-cd415fe4c18e'::uuid THEN 'class8_mathematics_07'
    WHEN 'b5e50807-668b-419a-861b-478af5897edc'::uuid THEN 'class8_mathematics_08'
    WHEN 'b06a8929-e1a8-44a5-a6da-3be21761baf4'::uuid THEN 'class8_mathematics_09'
    WHEN 'c5c21325-a92c-4b09-b0d8-f368c7983804'::uuid THEN 'class8_mathematics_10'
    WHEN 'c0fe161d-4e2b-40c6-8e1d-6406c0c3404e'::uuid THEN 'class8_mathematics_11'
    WHEN 'c84f2a29-0cbd-43bc-b2cc-f30a9bb8a773'::uuid THEN 'class8_mathematics_12'
    WHEN 'c6f4186e-3f1d-4982-8265-1be8e0264acb'::uuid THEN 'class8_mathematics_13'
    WHEN 'f486ffc6-3fa6-4939-8ed6-63bcc181a6e1'::uuid THEN 'class8_mathematics_14'
  END;

-- ── B. Individual chapter PDF → canonical chapter mappings ────────────────────
-- source_chapter_number matches actual questions.chapter_number per document.
-- sort_order 0 = individual PDF (queried before full-book NCERT at sort_order 1).

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class8_mathematics_01', '1e825e6a-cbd9-48f4-84b0-258e2c9a1041', 1, 'NCERT chapter PDF', 0, 1.0),
  ('class8_mathematics_02', '4060798d-9813-4727-9221-f5aa27230c63', 2, 'NCERT chapter PDF', 0, 1.0),
  ('class8_mathematics_03', '5c58b656-470f-4515-aa4a-d663893960d0', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_04', '1c1827fe-379a-4bd0-95ad-a0350180ce02', 4, 'NCERT chapter PDF', 0, 1.0),
  ('class8_mathematics_05', '95f23f67-895b-4dbd-adfd-412ac36ed387', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_06', '7849c1a7-167d-4e9f-bf8a-0969a8faebec', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_07', '5af616d3-f4d5-411b-899d-cd415fe4c18e', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_08', 'b5e50807-668b-419a-861b-478af5897edc', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_09', 'b06a8929-e1a8-44a5-a6da-3be21761baf4', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_10', 'c5c21325-a92c-4b09-b0d8-f368c7983804', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_11', 'c0fe161d-4e2b-40c6-8e1d-6406c0c3404e', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_12', 'c84f2a29-0cbd-43bc-b2cc-f30a9bb8a773', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_13', 'c6f4186e-3f1d-4982-8265-1be8e0264acb', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class8_mathematics_14', 'f486ffc6-3fa6-4939-8ed6-63bcc181a6e1', 1, 'NCERT worksheet PDF', 0, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;
