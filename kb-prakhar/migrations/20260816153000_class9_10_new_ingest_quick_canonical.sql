-- Quick Generate: remap listed Class 9/10 chapters onto the new-mode ingest.
-- Apply to production KB Postgres (KB_DATABASE_URL / Supabase) only.
--
-- Class 9: replace sources for canonical 01, 02, 03, 05, 06, 07.
--          Leave 04 (Algebraic Identities) and 08 (Sequences) unchanged.
-- Class 9 ch 2 maps BOTH Linear Polynomials documents as one combined bank.
-- Class 10: create canonical 01–10 from the new ingest (only sources).
--           Canonical 11–14 point at whatever documents already serve those chapters.

-- New-mode documents (Class 9)
-- Ch 1  b91f985d-39e4-4a5b-b528-40e0249efcad  Orienting Yourself: The Use of Coordinates
-- Ch 2  a478e7f5-9875-4e1c-a69b-eaf37236b8e9  Introduction to Linear Polynomials (82 Q)
-- Ch 2  6a7c959b-1754-4920-bf77-2d8aabdc734d  Introduction to Linear Polynomials (139 Q)
-- Ch 3  6cf4328b-d444-4509-982b-36b430d3de53  The World of Numbers
-- Ch 5  3c96dfab-2370-44ab-bff8-67f268d7b7bb  I'm Up and Down, and Round and Round
-- Ch 6  3dbb8635-dd49-4a87-a470-91714289af3a  Measuring Space: Perimeter and Area
-- Ch 7  fa7df32e-549c-4ec8-81e0-0e377e470626  The Mathematics of Maybe: Introduction to Probability
--
-- New-mode documents (Class 10)
-- Ch 1  01bbea8f-4c7c-4021-8e1b-42225977c2b3  Real Numbers
-- Ch 2  1f3e8778-45de-48ce-ba04-5c985d730868  Polynomials
-- Ch 3  e16e214e-1769-4878-bc1e-3caf7fdf2dd1  Pair of Linear Equations in Two Variables
-- Ch 4  67edf942-7422-485e-82bf-3677ccbba34a  Quadratic Equations
-- Ch 5  0ab9f5ac-2a74-4ae3-be25-925f3acdd312  Arithmetic Progressions
-- Ch 6  536f683b-f91f-495c-9565-e7b3c3c46db7  Triangles (Similarity)
-- Ch 7  c6c8d900-df37-4204-86c8-8546280f262a  Coordinate Geometry
-- Ch 8  da616f24-d551-43a5-8875-45f1441f4981  Introduction to Trigonometry
-- Ch 9  7442f081-c243-4372-b098-eb10cf021e1a  Some Applications of Trigonometry
-- Ch 10 3b975cc5-035e-44a5-add2-aa16a58e46b9  Circles

-- ── A. Backfill chapter_number on new ingest if NULL/0 ───────────────────────

UPDATE questions q
SET
  chapter_number = v.chapter_number,
  chapter_name = COALESCE(NULLIF(q.chapter_name, ''), v.chapter_name),
  updated_at = NOW()
FROM (
  VALUES
    ('b91f985d-39e4-4a5b-b528-40e0249efcad'::uuid, 1,  'Orienting Yourself: The Use of Coordinates'),
    ('a478e7f5-9875-4e1c-a69b-eaf37236b8e9'::uuid, 2,  'Introduction to Linear Polynomials'),
    ('6a7c959b-1754-4920-bf77-2d8aabdc734d'::uuid, 2,  'Introduction to Linear Polynomials'),
    ('6cf4328b-d444-4509-982b-36b430d3de53'::uuid, 3,  'The World of Numbers'),
    ('3c96dfab-2370-44ab-bff8-67f268d7b7bb'::uuid, 5,  'I''m Up and Down, and Round and Round'),
    ('3dbb8635-dd49-4a87-a470-91714289af3a'::uuid, 6,  'Measuring Space: Perimeter and Area'),
    ('fa7df32e-549c-4ec8-81e0-0e377e470626'::uuid, 7,  'The Mathematics of Maybe: Introduction to Probability'),
    ('01bbea8f-4c7c-4021-8e1b-42225977c2b3'::uuid, 1,  'Real Numbers'),
    ('1f3e8778-45de-48ce-ba04-5c985d730868'::uuid, 2,  'Polynomials'),
    ('e16e214e-1769-4878-bc1e-3caf7fdf2dd1'::uuid, 3,  'Pair of Linear Equations in Two Variables'),
    ('67edf942-7422-485e-82bf-3677ccbba34a'::uuid, 4,  'Quadratic Equations'),
    ('0ab9f5ac-2a74-4ae3-be25-925f3acdd312'::uuid, 5,  'Arithmetic Progressions'),
    ('536f683b-f91f-495c-9565-e7b3c3c46db7'::uuid, 6,  'Triangles (Similarity)'),
    ('c6c8d900-df37-4204-86c8-8546280f262a'::uuid, 7,  'Coordinate Geometry'),
    ('da616f24-d551-43a5-8875-45f1441f4981'::uuid, 8,  'Introduction to Trigonometry'),
    ('7442f081-c243-4372-b098-eb10cf021e1a'::uuid, 9,  'Some Applications of Trigonometry'),
    ('3b975cc5-035e-44a5-add2-aa16a58e46b9'::uuid, 10, 'Circles')
) AS v(document_id, chapter_number, chapter_name)
WHERE q.document_id = v.document_id
  AND (q.chapter_number IS NULL OR q.chapter_number = 0)
  AND (q.status IS NULL OR q.status NOT IN ('rejected', 'deleted', 'archived'));

-- ── B. Class 9: replace listed chapter sources ───────────────────────────────

DELETE FROM quick_chapter_source_mappings
WHERE canonical_chapter_id IN (
  'class9_mathematics_01',
  'class9_mathematics_02',
  'class9_mathematics_03',
  'class9_mathematics_05',
  'class9_mathematics_06',
  'class9_mathematics_07'
);

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class9_mathematics_01', 'b91f985d-39e4-4a5b-b528-40e0249efcad', 1, 'New ingest', 0, 1.0),
  ('class9_mathematics_02', 'a478e7f5-9875-4e1c-a69b-eaf37236b8e9', 2, 'New ingest (Linear Polynomials A)', 0, 1.0),
  ('class9_mathematics_02', '6a7c959b-1754-4920-bf77-2d8aabdc734d', 2, 'New ingest (Linear Polynomials B)', 0, 1.0),
  ('class9_mathematics_03', '6cf4328b-d444-4509-982b-36b430d3de53', 3, 'New ingest', 0, 1.0),
  ('class9_mathematics_05', '3c96dfab-2370-44ab-bff8-67f268d7b7bb', 5, 'New ingest', 0, 1.0),
  ('class9_mathematics_06', '3dbb8635-dd49-4a87-a470-91714289af3a', 6, 'New ingest', 0, 1.0),
  ('class9_mathematics_07', 'fa7df32e-549c-4ec8-81e0-0e377e470626', 7, 'New ingest', 0, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;

-- ── C. Class 10: canonical chapters 1–14 ─────────────────────────────────────

INSERT INTO quick_canonical_chapters (id, class_level, subject, chapter_number, title, board, book_label)
VALUES
  ('class10_mathematics_01', 'class_10', 'mathematics',  1, 'Real Numbers', 'NCERT', 'NCERT'),
  ('class10_mathematics_02', 'class_10', 'mathematics',  2, 'Polynomials', 'NCERT', 'NCERT'),
  ('class10_mathematics_03', 'class_10', 'mathematics',  3, 'Pair of Linear Equations in Two Variables', 'NCERT', 'NCERT'),
  ('class10_mathematics_04', 'class_10', 'mathematics',  4, 'Quadratic Equations', 'NCERT', 'NCERT'),
  ('class10_mathematics_05', 'class_10', 'mathematics',  5, 'Arithmetic Progressions', 'NCERT', 'NCERT'),
  ('class10_mathematics_06', 'class_10', 'mathematics',  6, 'Triangles (Similarity)', 'NCERT', 'NCERT'),
  ('class10_mathematics_07', 'class_10', 'mathematics',  7, 'Coordinate Geometry', 'NCERT', 'NCERT'),
  ('class10_mathematics_08', 'class_10', 'mathematics',  8, 'Introduction to Trigonometry', 'NCERT', 'NCERT'),
  ('class10_mathematics_09', 'class_10', 'mathematics',  9, 'Some Applications of Trigonometry', 'NCERT', 'NCERT'),
  ('class10_mathematics_10', 'class_10', 'mathematics', 10, 'Circles', 'NCERT', 'NCERT'),
  ('class10_mathematics_11', 'class_10', 'mathematics', 11, 'Areas Related to Circles', 'NCERT', 'NCERT'),
  ('class10_mathematics_12', 'class_10', 'mathematics', 12, 'Surface Areas and Volumes', 'NCERT', 'NCERT'),
  ('class10_mathematics_13', 'class_10', 'mathematics', 13, 'Statistics', 'NCERT', 'NCERT'),
  ('class10_mathematics_14', 'class_10', 'mathematics', 14, 'Probability', 'NCERT', 'NCERT')
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  book_label = EXCLUDED.book_label,
  updated_at = NOW();

-- Ch 1–10: new ingest only (drop any leftover mappings first).
DELETE FROM quick_chapter_source_mappings
WHERE canonical_chapter_id IN (
  'class10_mathematics_01',
  'class10_mathematics_02',
  'class10_mathematics_03',
  'class10_mathematics_04',
  'class10_mathematics_05',
  'class10_mathematics_06',
  'class10_mathematics_07',
  'class10_mathematics_08',
  'class10_mathematics_09',
  'class10_mathematics_10'
);

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class10_mathematics_01', '01bbea8f-4c7c-4021-8e1b-42225977c2b3',  1, 'New ingest', 0, 1.0),
  ('class10_mathematics_02', '1f3e8778-45de-48ce-ba04-5c985d730868',  2, 'New ingest', 0, 1.0),
  ('class10_mathematics_03', 'e16e214e-1769-4878-bc1e-3caf7fdf2dd1',  3, 'New ingest', 0, 1.0),
  ('class10_mathematics_04', '67edf942-7422-485e-82bf-3677ccbba34a',  4, 'New ingest', 0, 1.0),
  ('class10_mathematics_05', '0ab9f5ac-2a74-4ae3-be25-925f3acdd312',  5, 'New ingest', 0, 1.0),
  ('class10_mathematics_06', '536f683b-f91f-495c-9565-e7b3c3c46db7',  6, 'New ingest', 0, 1.0),
  ('class10_mathematics_07', 'c6c8d900-df37-4204-86c8-8546280f262a',  7, 'New ingest', 0, 1.0),
  ('class10_mathematics_08', 'da616f24-d551-43a5-8875-45f1441f4981',  8, 'New ingest', 0, 1.0),
  ('class10_mathematics_09', '7442f081-c243-4372-b098-eb10cf021e1a',  9, 'New ingest', 0, 1.0),
  ('class10_mathematics_10', '3b975cc5-035e-44a5-add2-aa16a58e46b9', 10, 'New ingest', 0, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;

-- Ch 11–14: keep every existing Class 10 mathematics document that already
-- serves those chapter numbers (today’s union). Do not attach the new 1–10 ingest.
INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
SELECT
  'class10_mathematics_' || LPAD(q.chapter_number::text, 2, '0'),
  q.document_id,
  q.chapter_number,
  COALESCE(NULLIF(MAX(d.source_name), ''), 'Existing Class 10 book'),
  0,
  1.0
FROM questions q
JOIN documents d ON d.id = q.document_id
WHERE q.document_id IS NOT NULL
  AND q.chapter_number BETWEEN 11 AND 14
  AND (q.status IS NULL OR q.status NOT IN ('rejected', 'deleted', 'archived'))
  AND REGEXP_REPLACE(COALESCE(q.class_level, ''), '^class_0?', '') = '10'
  AND (
    LOWER(COALESCE(q.subject, '')) IN ('mathematics', 'maths', 'math')
  )
  AND NOT (
    LOWER(COALESCE(q.book, d.source_name, '')) LIKE '%rd%sharma%'
  )
  AND q.document_id NOT IN (
    '01bbea8f-4c7c-4021-8e1b-42225977c2b3'::uuid,
    '1f3e8778-45de-48ce-ba04-5c985d730868'::uuid,
    'e16e214e-1769-4878-bc1e-3caf7fdf2dd1'::uuid,
    '67edf942-7422-485e-82bf-3677ccbba34a'::uuid,
    '0ab9f5ac-2a74-4ae3-be25-925f3acdd312'::uuid,
    '536f683b-f91f-495c-9565-e7b3c3c46db7'::uuid,
    'c6c8d900-df37-4204-86c8-8546280f262a'::uuid,
    'da616f24-d551-43a5-8875-45f1441f4981'::uuid,
    '7442f081-c243-4372-b098-eb10cf021e1a'::uuid,
    '3b975cc5-035e-44a5-add2-aa16a58e46b9'::uuid
  )
GROUP BY q.document_id, q.chapter_number
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;
