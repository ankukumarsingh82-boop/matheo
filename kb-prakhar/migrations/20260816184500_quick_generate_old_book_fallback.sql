-- Quick Generate: keep new ingest as sort_order 0; restore previous books as sort_order 1 fallback.
-- Apply to production KB Postgres (KB_DATABASE_URL / Supabase).

-- ── Class 9: previous worksheet PDFs + Ganita Manjari full book (01, 02, 03, 05, 06, 07) ─
-- Do not touch class9_mathematics_04 / _08 (already previous-only).

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class9_mathematics_01', 'd84ddf7d-1467-4256-8fa6-6ac6eafed48d', 1, 'NCERT worksheet PDF', 1, 1.0),
  ('class9_mathematics_01', 'd2fe4e00-11c4-4c54-9ab2-a36faf17d731', 1, 'NCERT worksheet PDF (earlier)', 1, 1.0),
  ('class9_mathematics_01', '8f271744-b5b0-4726-8dd2-201e648de25c', 1, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_02', 'c044b408-57a4-495c-855e-7bef2ae9d466', 1, 'NCERT worksheet PDF', 1, 1.0),
  ('class9_mathematics_02', '8f271744-b5b0-4726-8dd2-201e648de25c', 2, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_03', '19b16ca3-2f45-4686-a8a4-a93ecff084bb', 1, 'NCERT worksheet PDF', 1, 1.0),
  ('class9_mathematics_03', '8f271744-b5b0-4726-8dd2-201e648de25c', 3, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_05', '1582f7b8-454d-4a5b-953a-f4a4559a5094', 1, 'NCERT worksheet PDF', 1, 1.0),
  ('class9_mathematics_05', '8f271744-b5b0-4726-8dd2-201e648de25c', 5, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_06', '02484871-1a9b-4915-9808-549ef2cef26f', 1, 'NCERT worksheet PDF', 1, 1.0),
  ('class9_mathematics_06', '8f271744-b5b0-4726-8dd2-201e648de25c', 6, 'Ganita Manjari full book', 1, 1.0),
  ('class9_mathematics_07', 'cddb322a-ba11-447b-a16e-51a823e34b0a', 1, 'NCERT worksheet PDF', 1, 1.0),
  ('class9_mathematics_07', '8f271744-b5b0-4726-8dd2-201e648de25c', 7, 'Ganita Manjari full book', 1, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;

-- Keep new ingest first if a previous apply left it at another sort_order.
UPDATE quick_chapter_source_mappings
SET sort_order = 0, source_label = COALESCE(NULLIF(source_label, ''), 'New ingest')
WHERE canonical_chapter_id IN (
  'class9_mathematics_01',
  'class9_mathematics_02',
  'class9_mathematics_03',
  'class9_mathematics_05',
  'class9_mathematics_06',
  'class9_mathematics_07'
)
  AND document_id IN (
    'b91f985d-39e4-4a5b-b528-40e0249efcad'::uuid,
    'a478e7f5-9875-4e1c-a69b-eaf37236b8e9'::uuid,
    '6a7c959b-1754-4920-bf77-2d8aabdc734d'::uuid,
    '6cf4328b-d444-4509-982b-36b430d3de53'::uuid,
    '3c96dfab-2370-44ab-bff8-67f268d7b7bb'::uuid,
    '3dbb8635-dd49-4a87-a470-91714289af3a'::uuid,
    'fa7df32e-549c-4ec8-81e0-0e377e470626'::uuid
  );

-- ── Class 10 ch 1–10: existing NCERT chapter PDFs as sort_order 1 ─────────────
-- These docs store questions at chapter_number = 1 (same pattern as ch 11–14).

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class10_mathematics_01', 'e709037f-7c6a-4b78-b525-e0fc94a51fed', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class10_mathematics_02', '298a19fa-e367-46fa-b7ad-396cf1b743b6', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class10_mathematics_03', '6b7221b1-f882-4f06-a0b1-71cbfc43b58b', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class10_mathematics_04', 'ecc674a6-234f-4e0e-b137-13fca688627e', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class10_mathematics_05', '1c942de9-2f18-4baa-aad9-ff53a1e32ee0', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class10_mathematics_06', '5be709f9-eb78-41fa-8c7a-5bed979ebe96', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class10_mathematics_07', 'b8c4044b-0565-4d9b-b22f-0f8a58d6a289', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class10_mathematics_08', '8b3af202-3ff9-436c-8ba4-e30313b15b9c', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class10_mathematics_08', 'ef0e29de-9c3e-4bf7-9a4f-2f2aedf339ff', 1, 'NCERT chapter PDF (identities)', 1, 1.0),
  ('class10_mathematics_09', '2a766195-5b4b-4c3f-ba16-a6e3e6528f8b', 1, 'NCERT chapter PDF', 1, 1.0),
  ('class10_mathematics_10', '13ed17a6-2b29-4dfd-87aa-f5403601ff97', 1, 'NCERT chapter PDF', 1, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;

-- Keep Class 10 new ingest first if a previous apply left it at another sort_order.
UPDATE quick_chapter_source_mappings
SET sort_order = 0, source_label = COALESCE(NULLIF(source_label, ''), 'New ingest')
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
)
  AND document_id IN (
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
  );
