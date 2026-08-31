-- Quick Generate / Custom Select: Class 9 Science (Physics) chapters that have
-- a question bank in KB. Class 9 classrooms are Science; questions.subject is physics.
-- Apply to KB Postgres (KB_DATABASE_URL / Supabase).
--
-- Ch 4  0529b5ed-1832-45b2-af72-5500e8b9571a  Class9_Describing_Motion_Around_Us_Question_Bank.pdf
-- Ch 4  96c501be-ae91-467b-9988-f7828ea8c017  Class9_Science_Chapter7_Question_Bank.pdf (Motion content)
-- Ch 6  9981f16a-5dc2-4b87-b06a-d1e556f02e9e  Class9_How_Forces_Affect_Motion_Question_Bank.pdf
-- Ch 6  6e5e47ce-2823-4d2c-8f5f-1b22f06fa7e1  Worksheet-Physics-Grade9.pdf
-- Ch 7  0c9a1ea1-22b5-4b19-8813-e32ea809b445  Worksheet-Physics-Grade9-2.pdf
-- Ch10  5cd3fe2c-f392-4a03-8a16-735ade6d8216  Worksheet-Physics-Grade9-3.pdf

INSERT INTO quick_canonical_chapters (id, class_level, subject, chapter_number, title, board, book_label)
VALUES
  ('class9_science_04', 'class_09', 'science',  4, 'Describing Motion Around Us', 'NCERT', 'Science'),
  ('class9_science_06', 'class_09', 'science',  6, 'How Forces Affect Motion', 'NCERT', 'Science'),
  ('class9_science_07', 'class_09', 'science',  7, 'Work, Energy, and Simple Machines', 'NCERT', 'Science'),
  ('class9_science_10', 'class_09', 'science', 10, 'Sound Waves: Characteristics and Applications', 'NCERT', 'Science')
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  book_label = EXCLUDED.book_label,
  class_level = EXCLUDED.class_level,
  subject = EXCLUDED.subject,
  chapter_number = EXCLUDED.chapter_number,
  updated_at = NOW();

INSERT INTO quick_chapter_source_mappings
  (canonical_chapter_id, document_id, source_chapter_number, source_label, sort_order, weight)
VALUES
  ('class9_science_04', '0529b5ed-1832-45b2-af72-5500e8b9571a', 4, 'Question bank', 0, 1.0),
  ('class9_science_04', '96c501be-ae91-467b-9988-f7828ea8c017', 4, 'Question bank (Motion PDF)', 1, 1.0),
  ('class9_science_06', '9981f16a-5dc2-4b87-b06a-d1e556f02e9e', 6, 'Question bank', 0, 1.0),
  ('class9_science_06', '6e5e47ce-2823-4d2c-8f5f-1b22f06fa7e1', 6, 'Practice worksheet', 1, 1.0),
  ('class9_science_07', '0c9a1ea1-22b5-4b19-8813-e32ea809b445', 7, 'Practice worksheet', 0, 1.0),
  ('class9_science_10', '5cd3fe2c-f392-4a03-8a16-735ade6d8216', 10, 'Practice worksheet', 0, 1.0)
ON CONFLICT (canonical_chapter_id, document_id, source_chapter_number) DO UPDATE SET
  source_label = EXCLUDED.source_label,
  sort_order = EXCLUDED.sort_order,
  weight = EXCLUDED.weight;
