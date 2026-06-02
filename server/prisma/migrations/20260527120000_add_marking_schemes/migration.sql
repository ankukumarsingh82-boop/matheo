CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS "MarkingScheme" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board TEXT NOT NULL DEFAULT 'CBSE',
  subject TEXT NOT NULL DEFAULT 'Math',
  chapter TEXT,
  topic TEXT,
  concept TEXT,
  source TEXT,
  question TEXT NOT NULL,
  answer TEXT,
  "totalMarks" INTEGER NOT NULL,
  rubric JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "MarkingScheme_board_subject_idx"
ON "MarkingScheme"(board, subject);

CREATE INDEX IF NOT EXISTS "MarkingScheme_chapter_topic_idx"
ON "MarkingScheme"(chapter, topic);

CREATE INDEX IF NOT EXISTS "MarkingScheme_concept_idx"
ON "MarkingScheme"(concept);
