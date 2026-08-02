-- Quick Generate: Class 9 NCERT Ganita Manjari (2026–27) — 8 chapters.
-- Apply to KB Postgres (KB_DATABASE_URL / Supabase).
--
-- Full book (explicit chapter_number 1–8):
--   8f271744-b5b0-4726-8dd2-201e648de25c  2026-27 NCERT 9 Ganita Manjari (Maths) Full Book PDF.pdf
--
-- Per-chapter worksheets (chapter_number NULL → backfill to 1):
-- Ch 1  d84ddf7d-1467-4256-8fa6-6ac6eafed48d  Orienting Yourself- The Use of Coordinates- class_09.pdf
-- Ch 1+ d2fe4e00-11c4-4c54-9ab2-a36faf17d731  Class 9-Orienting Yourself- The Use of Coordinates.pdf
-- Ch 2  c044b408-57a4-495c-855e-7bef2ae9d466  Introduction to Linear Polynomials-class_09.pdf
-- Ch 3  19b16ca3-2f45-4686-a8a4-a93ecff084bb  The World of Numbers-class_09.pdf
-- Ch 4  cd64267e-ef3c-4c9a-a218-be93b62e6e69  Exploring Algebraic Identities-class_09.pdf
-- Ch 5  1582f7b8-454d-4a5b-953a-f4a4559a5094  Up-and-Down-Round-and-Round-class_09.pdf
-- Ch 6  02484871-1a9b-4915-9808-549ef2cef26f  Measuring Space- Perimeter and Area-class_09.pdf
-- Ch 7  cddb322a-ba11-447b-a16e-51a823e34b0a  The Mathematics of Maybe- Introduction to Probability-class_09.pdf
-- Ch 8  f35a093f-5bd4-49d8-86b7-0c872d3b9499  Predicting What Comes Next- Exploring Sequences and Progressions-class_09.pdf

-- ── A. Canonical chapters ────────────────────────────────────────────────────

INSERT INTO quick_canonical_chapters (id, class_level, subject, chapter_number, title, board, book_label)
VALUES
  ('class9_mathematics_01', 'class_09', 'mathematics', 1, 'Orienting Yourself: The Use of Coordinates', 'NCERT', 'Ganita Manjari'),
  ('class9_mathematics_02', 'class_09', 'mathematics', 2, 'Introduction to Linear Polynomials', 'NCERT', 'Ganita Manjari'),
  ('class9_mathematics_03', 'class_09', 'mathematics', 3, 'The World of Numbers', 'NCERT', 'Ganita Manjari'),
  ('class9_mathematics_04', 'class_09', 'mathematics', 4, 'Exploring Algebraic Identities', 'NCERT', 'Ganita Manjari'),
  ('class9_mathematics_05', 'class_09', 'mathematics', 5, 'I''m Up and Down, and Round and Round', 'NCERT', 'Ganita Manjari'),
  ('class9_mathematics_06', 'class_09', 'mathematics', 6, 'Measuring Space: Perimeter and Area', 'NCERT', 'Ganita Manjari'),
  ('class9_mathematics_07', 'class_09', 'mathematics', 7, 'The Mathematics of Maybe: Introduction to Probability', 'NCERT', 'Ganita Manjari'),
  ('class9_mathematics_08', 'class_09', 'mathematics', 8, 'Predicting What Comes Next: Exploring Sequences and Progressions', 'NCERT', 'Ganita Manjari')
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  book_label = EXCLUDED.book_label,
  updated_at = NOW();

-- ── B. Backfill worksheet chapter_number (NULL/0 → 1) ────────────────────────

UPDATE questions q
SET
  chapter_number = 1,
  chapter_name = COALESCE(NULLIF(q.chapter_name, ''), c.title),
  updated_at = NOW()
FROM quick_canonical_chapters c
WHERE q.document_id IN (
  'd84ddf7d-1467-4256-8fa6-6ac6eafed48d'::uuid,
  'd2fe4e00-11c4-4c54-9ab2-a36faf17d731'::uuid,
  'c044b408-57a4-495c-855e-7bef2ae9d466'::uuid,
  '19b16ca3-2f45-4686-a8a4-a93ecff084bb'::uuid,
  'cd64267e-ef3c-4c9a-a218-be93b62e6e69'::uuid,
  '1582f7b8-454d-4a5b-953a-f4a4559a5094'::uuid,
  '02484871-1a9b-4915-9808-549ef2cef26f'::uuid,
  'cddb322a-ba11-447b-a16e-51a823e34b0a'::uuid,
  'f35a093f-5bd4-49d8-86b7-0c872d3b9499'::uuid
)
  AND (q.chapter_number IS NULL OR q.chapter_number = 0)
  AND (q.status IS NULL OR q.status NOT IN ('rejected', 'deleted', 'archived'))
  AND c.id = CASE q.document_id
    WHEN 'd84ddf7d-1467-4256-8fa6-6ac6eafed48d'::uuid THEN 'class9_mathematics_01'
    WHEN 'd2fe4e00-11c4-4c54-9ab2-a36faf17d731'::uuid THEN 'class9_mathematics_01'
    WHEN 'c044b408-57a4-495c-855e-7bef2ae9d466'::uuid THEN 'class9_mathematics_02'
    WHEN '19b16ca3-2f45-4686-a8a4-a93ecff084bb'::uuid THEN 'class9_mathematics_03'
    WHEN 'cd64267e-ef3c-4c9a-a218-be93b62e6e69'::uuid THEN 'class9_mathematics_04'
    WHEN '1582f7b8-454d-4a5b-953a-f4a4559a5094'::uuid THEN 'class9_mathematics_05'
    WHEN '02484871-1a9b-4915-9808-549ef2cef26f'::uuid THEN 'class9_mathematics_06'
    WHEN 'cddb322a-ba11-447b-a16e-51a823e34b0a'::uuid THEN 'class9_mathematics_07'
    WHEN 'f35a093f-5bd4-49d8-86b7-0c872d3b9499'::uuid THEN 'class9_mathematics_08'
  END;

-- Clean noisy OCR chapter_name on full-book Ch 1.
UPDATE questions
SET
  chapter_name = 'Orienting Yourself: The Use of Coordinates',
  updated_at = NOW()
WHERE document_id = '8f271744-b5b0-4726-8dd2-201e648de25c'::uuid
  AND chapter_number = 1
  AND (status IS NULL OR status NOT IN ('rejected', 'deleted', 'archived'))
  AND (chapter_name IS NULL OR chapter_name = '' OR chapter_name NOT ILIKE 'Orienting Yourself%');

-- ── C. Source mappings: worksheets (sort_order 0) + full book (sort_order 1) ─

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  -- Worksheets
  ('class9_mathematics_01', 'd84ddf7d-1467-4256-8fa6-6ac6eafed48d', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class9_mathematics_01', 'd2fe4e00-11c4-4c54-9ab2-a36faf17d731', 1, 'NCERT worksheet PDF (earlier)', 0, 1.0),
  ('class9_mathematics_02', 'c044b408-57a4-495c-855e-7bef2ae9d466', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class9_mathematics_03', '19b16ca3-2f45-4686-a8a4-a93ecff084bb', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class9_mathematics_04', 'cd64267e-ef3c-4c9a-a218-be93b62e6e69', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class9_mathematics_05', '1582f7b8-454d-4a5b-953a-f4a4559a5094', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class9_mathematics_06', '02484871-1a9b-4915-9808-549ef2cef26f', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class9_mathematics_07', 'cddb322a-ba11-447b-a16e-51a823e34b0a', 1, 'NCERT worksheet PDF', 0, 1.0),
  ('class9_mathematics_08', 'f35a093f-5bd4-49d8-86b7-0c872d3b9499', 1, 'NCERT worksheet PDF', 0, 1.0),
  -- Full book Ganita Manjari
  ('class9_mathematics_01', '8f271744-b5b0-4726-8dd2-201e648de25c', 1, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_02', '8f271744-b5b0-4726-8dd2-201e648de25c', 2, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_03', '8f271744-b5b0-4726-8dd2-201e648de25c', 3, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_04', '8f271744-b5b0-4726-8dd2-201e648de25c', 4, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_05', '8f271744-b5b0-4726-8dd2-201e648de25c', 5, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_06', '8f271744-b5b0-4726-8dd2-201e648de25c', 6, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_07', '8f271744-b5b0-4726-8dd2-201e648de25c', 7, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_08', '8f271744-b5b0-4726-8dd2-201e648de25c', 8, 'Ganita Manjari full book', 1, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;
