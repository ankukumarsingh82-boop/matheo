-- Quick Generate: map Class 8 NCERT canonical chapters → RS Aggarwal + RD Sharma.
-- Also adds canonical Ch 14 (Area), renames Ch 13 (Algebra Play), and fixes RD Sharma chapter_number from exercise prefix.

-- Document IDs
-- NCERT Part I:  d741cf97-329a-4289-b108-1d82f0d50ad0
-- NCERT Part II: f6ab84d0-f4f6-4c11-8c30-9529e3a436fc, 055439e0-9b9b-41ec-ac92-e3c608aad24a
-- RS Aggarwal:   f09312ee-7fd9-47a2-9255-23be3aa07c70
-- RD Sharma:     b1989205-8a35-433a-b8a0-4be3a7eb3acf

-- ── Canonical chapter 13 / 14 split (Algebra Play + Area) ─────────────────────

INSERT INTO quick_canonical_chapters (id, class_level, subject, chapter_number, title, board, book_label)
VALUES ('class8_mathematics_14', 'class_08', 'mathematics', 14, 'Area', 'NCERT', 'Ganita Prakash')
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  book_label = EXCLUDED.book_label,
  updated_at = NOW();

UPDATE quick_canonical_chapters
SET title = 'Algebra Play', updated_at = NOW()
WHERE id = 'class8_mathematics_13';

-- Move NCERT Area sources from canonical 13 → 14
DELETE FROM quick_chapter_source_mappings
WHERE canonical_chapter_id = 'class8_mathematics_13'
  AND document_id IN (
    'f6ab84d0-f4f6-4c11-8c30-9529e3a436fc'::uuid,
    '055439e0-9b9b-41ec-ac92-e3c608aad24a'::uuid
  )
  AND source_chapter_number = 7;

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class8_mathematics_14', 'f6ab84d0-f4f6-4c11-8c30-9529e3a436fc', 7, 'NCERT Part II', 1, 1.0),
  ('class8_mathematics_14', '055439e0-9b9b-41ec-ac92-e3c608aad24a', 7, 'NCERT Part II (alt)', 1, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;

-- Second Part II ingest (larger pool) on existing canonical 8–12
INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class8_mathematics_08', '055439e0-9b9b-41ec-ac92-e3c608aad24a', 1, 'NCERT Part II (alt)', 1, 1.0),
  ('class8_mathematics_09', '055439e0-9b9b-41ec-ac92-e3c608aad24a', 2, 'NCERT Part II (alt)', 1, 1.0),
  ('class8_mathematics_10', '055439e0-9b9b-41ec-ac92-e3c608aad24a', 3, 'NCERT Part II (alt)', 1, 1.0),
  ('class8_mathematics_11', '055439e0-9b9b-41ec-ac92-e3c608aad24a', 4, 'NCERT Part II (alt)', 1, 1.0),
  ('class8_mathematics_12', '055439e0-9b9b-41ec-ac92-e3c608aad24a', 5, 'NCERT Part II (alt)', 1, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO NOTHING;

-- ── RD Sharma: derive chapter_number from exercise prefix (e.g. "6.5" → 6) ───
-- Only updates rows with a parseable exercise; unmapped rows keep chapter_number = 1.

UPDATE questions
SET
  chapter_number = split_part(exercise, '.', 1)::integer,
  updated_at = NOW()
WHERE document_id = 'b1989205-8a35-433a-b8a0-4be3a7eb3acf'::uuid
  AND exercise ~ '^[0-9]+\.'
  AND split_part(exercise, '.', 1)::integer BETWEEN 1 AND 30
  AND parent_question_id IS NULL;

-- ── RS Aggarwal + RD Sharma supplemental mappings ───────────────────────────
-- sort_order: 2 = RS Aggarwal, 3 = RD Sharma (NCERT remains 1 from prior migration)

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  -- 1. A Square and A Cube → RS ch3; RD ch3–4 (squares/cubes)
  ('class8_mathematics_01', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 3, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_01', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 3, 'RD Sharma', 3, 0.85),
  ('class8_mathematics_01', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 4, 'RD Sharma', 3, 0.85),

  -- 2. Power Play → RS ch2; RD ch2
  ('class8_mathematics_02', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 2, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_02', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 2, 'RD Sharma', 3, 0.85),

  -- 3. A Story of Numbers → RS ch1; RD ch1
  ('class8_mathematics_03', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 1, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_03', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 1, 'RD Sharma', 3, 0.85),

  -- 4. Quadrilaterals → RS ch17; RD ch17 (constructions)
  ('class8_mathematics_04', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 17, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_04', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 17, 'RD Sharma', 3, 0.85),

  -- 5. Number Play → RS ch4; RD ch5
  ('class8_mathematics_05', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 4, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_05', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 5, 'RD Sharma', 3, 0.85),

  -- 6. We Distribute… → RS ch12–13; RD ch6 (identities)
  ('class8_mathematics_06', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 12, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_06', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 13, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_06', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 6, 'RD Sharma', 3, 0.85),

  -- 7. Proportional Reasoning I → RS ch6,9,10; RD ch9–10,13
  ('class8_mathematics_07', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 6, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_07', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 9, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_07', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 10, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_07', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 9, 'RD Sharma', 3, 0.85),
  ('class8_mathematics_07', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 10, 'RD Sharma', 3, 0.85),
  ('class8_mathematics_07', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 13, 'RD Sharma', 3, 0.75),

  -- 8. Fractions in Disguise → RS ch1,15; RD ch6,8
  ('class8_mathematics_08', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 1, 'RS Aggarwal', 2, 0.75),
  ('class8_mathematics_08', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 15, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_08', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 6, 'RD Sharma', 3, 0.8),
  ('class8_mathematics_08', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 8, 'RD Sharma', 3, 0.85),

  -- 9. Baudhayana–Pythagoras → RS ch19 (low); RD ch17–18 (low)
  ('class8_mathematics_09', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 19, 'RS Aggarwal', 2, 0.5),
  ('class8_mathematics_09', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 17, 'RD Sharma', 3, 0.5),
  ('class8_mathematics_09', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 18, 'RD Sharma', 3, 0.5),

  -- 10. Proportional Reasoning II → RS ch9–10; RD ch12
  ('class8_mathematics_10', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 9, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_10', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 10, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_10', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 12, 'RD Sharma', 3, 0.85),

  -- 11. Exploring Geometric Themes → RS ch18–19; RD ch17–18,20
  ('class8_mathematics_11', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 18, 'RS Aggarwal', 2, 0.8),
  ('class8_mathematics_11', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 19, 'RS Aggarwal', 2, 0.8),
  ('class8_mathematics_11', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 17, 'RD Sharma', 3, 0.75),
  ('class8_mathematics_11', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 18, 'RD Sharma', 3, 0.75),
  ('class8_mathematics_11', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 20, 'RD Sharma', 3, 0.8),

  -- 12. Tales by Dots and Lines → RD ch21 (graphs/coordinates proxy)
  ('class8_mathematics_12', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 21, 'RD Sharma', 3, 0.85),

  -- 13. Algebra Play → RS ch12–15; RD ch6–8 (no NCERT Part II ch6 in KB yet)
  ('class8_mathematics_13', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 12, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_13', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 13, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_13', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 14, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_13', 'f09312ee-7fd9-47a2-9255-23be3aa07c70', 15, 'RS Aggarwal', 2, 0.9),
  ('class8_mathematics_13', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 6, 'RD Sharma', 3, 0.85),
  ('class8_mathematics_13', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 7, 'RD Sharma', 3, 0.85),
  ('class8_mathematics_13', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 8, 'RD Sharma', 3, 0.85),

  -- 14. Area → RD ch14,20 (mensuration)
  ('class8_mathematics_14', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 14, 'RD Sharma', 3, 0.9),
  ('class8_mathematics_14', 'b1989205-8a35-433a-b8a0-4be3a7eb3acf', 20, 'RD Sharma', 3, 0.85)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;
