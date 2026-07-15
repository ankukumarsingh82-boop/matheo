-- AssignmentSubmission: resubmit / first-submit tracking
ALTER TABLE "AssignmentSubmission" ADD COLUMN IF NOT EXISTS "firstSubmittedAt" TIMESTAMP(3);
ALTER TABLE "AssignmentSubmission" ADD COLUMN IF NOT EXISTS "resubmitCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AssignmentSubmission" ADD COLUMN IF NOT EXISTS "reopenedAfterReturn" BOOLEAN NOT NULL DEFAULT false;

-- Universal cognitive evidence observations
CREATE TABLE IF NOT EXISTS "StudentEvidenceObservation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "attemptId" TEXT NOT NULL,
  "submissionId" TEXT,
  "worksheetQuestionId" TEXT,
  "conceptId" TEXT,
  "family" TEXT NOT NULL,
  "dimension" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "score" DOUBLE PRECISION,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "evidenceRefs" JSONB,
  "rawNote" TEXT,
  "schemaVersion" TEXT NOT NULL DEFAULT 'evidence-observation@1',
  "modelVersion" TEXT NOT NULL DEFAULT 'universal-cognition@1',
  "promptVersion" TEXT,
  "sourceEventId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentEvidenceObservation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "StudentEvidenceObservation_userId_dimension_createdAt_idx"
  ON "StudentEvidenceObservation"("userId", "dimension", "createdAt");
CREATE INDEX IF NOT EXISTS "StudentEvidenceObservation_attemptId_idx"
  ON "StudentEvidenceObservation"("attemptId");
CREATE INDEX IF NOT EXISTS "StudentEvidenceObservation_submissionId_idx"
  ON "StudentEvidenceObservation"("submissionId");
CREATE INDEX IF NOT EXISTS "StudentEvidenceObservation_family_dimension_idx"
  ON "StudentEvidenceObservation"("family", "dimension");
CREATE INDEX IF NOT EXISTS "StudentEvidenceObservation_conceptId_createdAt_idx"
  ON "StudentEvidenceObservation"("conceptId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "StudentEvidenceObservation" ADD CONSTRAINT "StudentEvidenceObservation_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "StudentEvidenceObservation" ADD CONSTRAINT "StudentEvidenceObservation_attemptId_fkey"
    FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "StudentEvidenceObservation" ADD CONSTRAINT "StudentEvidenceObservation_submissionId_fkey"
    FOREIGN KEY ("submissionId") REFERENCES "AssignmentSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "StudentEvidenceObservation" ADD CONSTRAINT "StudentEvidenceObservation_worksheetQuestionId_fkey"
    FOREIGN KEY ("worksheetQuestionId") REFERENCES "WorksheetQuestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "StudentEvidenceObservation" ADD CONSTRAINT "StudentEvidenceObservation_conceptId_fkey"
    FOREIGN KEY ("conceptId") REFERENCES "Concept"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
