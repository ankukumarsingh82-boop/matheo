-- SessionContext: HOMEWORK
ALTER TYPE "SessionContext" ADD VALUE IF NOT EXISTS 'HOMEWORK';

-- Attempt: universal observation fields + homework linkage
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS "performanceRatio" DOUBLE PRECISION;
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS "extractionConfidence" DOUBLE PRECISION;
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS "observationSchemaVersion" TEXT;
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS "observationPayload" JSONB;
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS "assignmentSubmissionId" TEXT;
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS "worksheetQuestionId" TEXT;

CREATE INDEX IF NOT EXISTS "Attempt_assignmentSubmissionId_idx" ON "Attempt"("assignmentSubmissionId");
CREATE UNIQUE INDEX IF NOT EXISTS "Attempt_assignmentSubmissionId_worksheetQuestionId_key"
  ON "Attempt"("assignmentSubmissionId", "worksheetQuestionId")
  WHERE "assignmentSubmissionId" IS NOT NULL AND "worksheetQuestionId" IS NOT NULL;

DO $$ BEGIN
  ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_assignmentSubmissionId_fkey"
    FOREIGN KEY ("assignmentSubmissionId") REFERENCES "AssignmentSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_worksheetQuestionId_fkey"
    FOREIGN KEY ("worksheetQuestionId") REFERENCES "WorksheetQuestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- LearningEvent + ConceptEvidence schema versions
ALTER TABLE "LearningEvent" ADD COLUMN IF NOT EXISTS "payloadSchemaVersion" TEXT;
ALTER TABLE "ConceptEvidence" ADD COLUMN IF NOT EXISTS "metadataSchemaVersion" TEXT;

-- AssignmentQuestionGrade traceability
ALTER TABLE "AssignmentQuestionGrade" ADD COLUMN IF NOT EXISTS "attemptId" TEXT;
ALTER TABLE "AssignmentQuestionGrade" ADD COLUMN IF NOT EXISTS "markingSchemaVersion" TEXT;
CREATE INDEX IF NOT EXISTS "AssignmentQuestionGrade_attemptId_idx" ON "AssignmentQuestionGrade"("attemptId");

DO $$ BEGIN
  ALTER TABLE "AssignmentQuestionGrade" ADD CONSTRAINT "AssignmentQuestionGrade_attemptId_fkey"
    FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Mastery caches: versioned derived state
ALTER TABLE "MasteryTrajectory" ADD COLUMN IF NOT EXISTS "modelVersion" TEXT NOT NULL DEFAULT 'concept-trajectory@1';
ALTER TABLE "MasteryTrajectory" ADD COLUMN IF NOT EXISTS "isDerivedCache" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "MasteryEvent" ADD COLUMN IF NOT EXISTS "modelVersion" TEXT NOT NULL DEFAULT 'concept-trajectory@1';
ALTER TABLE "MasteryEvent" ADD COLUMN IF NOT EXISTS "observationPayload" JSONB;
ALTER TABLE "MasterySnapshot" ADD COLUMN IF NOT EXISTS "modelVersion" TEXT NOT NULL DEFAULT 'unit-bkt@1';

-- Prisma-managed view of student_memory_chunks (table created in prior migration)
-- Ensure FK from user_id exists; embedding column stays outside Prisma.
DO $$ BEGIN
  ALTER TABLE "student_memory_chunks"
    ADD CONSTRAINT "student_memory_chunks_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_memory_chunks"
    ADD CONSTRAINT "student_memory_chunks_concept_id_fkey"
    FOREIGN KEY ("concept_id") REFERENCES "Concept"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "student_memory_chunks_user_id_created_at_idx"
  ON "student_memory_chunks"("user_id", "created_at");

CREATE INDEX IF NOT EXISTS "student_memory_chunks_concept_id_idx"
  ON "student_memory_chunks"("concept_id");

CREATE INDEX IF NOT EXISTS student_memory_chunks_embedding_hnsw_idx
  ON student_memory_chunks
  USING hnsw (embedding vector_cosine_ops);
