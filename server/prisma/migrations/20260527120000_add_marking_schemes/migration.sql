CREATE EXTENSION IF NOT EXISTS vector;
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

CREATE TABLE IF NOT EXISTS marking_scheme_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  marking_scheme_id UUID NOT NULL REFERENCES "MarkingScheme"(id) ON DELETE CASCADE,
  board TEXT NOT NULL DEFAULT 'CBSE',
  subject TEXT NOT NULL DEFAULT 'Math',
  chapter TEXT,
  topic TEXT,
  concept TEXT,
  content TEXT NOT NULL,
  embedding vector(1536) NOT NULL,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS marking_scheme_chunks_filter_idx
ON marking_scheme_chunks(board, subject, chapter, topic);

CREATE INDEX IF NOT EXISTS marking_scheme_chunks_embedding_idx
ON marking_scheme_chunks
USING ivfflat (embedding vector_cosine_ops)
WITH (lists = 100);
