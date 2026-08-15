-- Consolidation memory + Tier-2 narrative notes

CREATE TYPE "ConsolidationPatternType" AS ENUM (
  'repeated_misconception',
  'co_occurrence',
  'streak',
  'position_effect',
  'concept_correlation'
);

CREATE TYPE "MemoryNoteTier" AS ENUM (
  'chapter',
  'global'
);

CREATE TABLE "consolidation_cursor" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "chapter_code" TEXT NOT NULL,
  "last_scan_at" TIMESTAMP(3),
  "episodes_since_last_scan" INTEGER NOT NULL DEFAULT 0,
  "last_episode_at" TIMESTAMP(3),
  "last_counted_submission_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "consolidation_cursor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "consolidation_cursor_user_id_chapter_code_key"
  ON "consolidation_cursor"("user_id", "chapter_code");
CREATE INDEX "consolidation_cursor_episodes_since_last_scan_idx"
  ON "consolidation_cursor"("episodes_since_last_scan");

ALTER TABLE "consolidation_cursor"
  ADD CONSTRAINT "consolidation_cursor_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "student_consolidated_patterns" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "chapter_code" TEXT NOT NULL,
  "pattern_type" "ConsolidationPatternType" NOT NULL,
  "pattern_key" TEXT NOT NULL,
  "related_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "concept_scope" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "occurrence_count" INTEGER NOT NULL DEFAULT 1,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "window_start" TIMESTAMP(3),
  "window_end" TIMESTAMP(3),
  "source_episode_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "source_seo_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "detected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "student_consolidated_patterns_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_consolidated_patterns_user_id_chapter_code_pattern_key_key"
  ON "student_consolidated_patterns"("user_id", "chapter_code", "pattern_key");
CREATE INDEX "student_consolidated_patterns_user_id_chapter_code_pattern_type_idx"
  ON "student_consolidated_patterns"("user_id", "chapter_code", "pattern_type");

ALTER TABLE "student_consolidated_patterns"
  ADD CONSTRAINT "student_consolidated_patterns_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "student_memory_notes" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "tier" "MemoryNoteTier" NOT NULL,
  "chapter_code" TEXT,
  "note_text" TEXT NOT NULL,
  "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "is_current" BOOLEAN NOT NULL DEFAULT true,
  "source_consolidation_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_memory_notes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "student_memory_notes_user_id_tier_chapter_code_is_current_idx"
  ON "student_memory_notes"("user_id", "tier", "chapter_code", "is_current");

ALTER TABLE "student_memory_notes"
  ADD CONSTRAINT "student_memory_notes_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
