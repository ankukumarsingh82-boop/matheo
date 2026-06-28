CREATE TABLE IF NOT EXISTS "WorksheetDraft" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "classId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sourceKind" "WorksheetSourceKind" NOT NULL,
    "subject" TEXT NOT NULL DEFAULT 'math',
    "gradeLevel" "GradeLevel",
    "bookLabel" TEXT,
    "chapterLabel" TEXT,
    "exerciseLabel" TEXT,
    "instructions" TEXT,
    "uploadedFileUrl" TEXT,
    "uploadedFileName" TEXT,
    "status" "WorksheetDraftStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorksheetDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WorksheetQuestion" (
    "id" TEXT NOT NULL,
    "worksheetDraftId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "WorksheetQuestionKind" NOT NULL DEFAULT 'FREE_RESPONSE',
    "questionRef" TEXT,
    "prompt" TEXT NOT NULL,
    "answer" TEXT,
    "marks" DOUBLE PRECISION,
    "options" JSONB,
    "solution" JSONB,
    "sourceLabel" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorksheetQuestion_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ClassAssignment" ADD COLUMN IF NOT EXISTS "worksheetDraftId" TEXT;

CREATE INDEX IF NOT EXISTS "WorksheetDraft_classId_status_updatedAt_idx" ON "WorksheetDraft"("classId", "status", "updatedAt");
CREATE INDEX IF NOT EXISTS "WorksheetDraft_teacherId_updatedAt_idx" ON "WorksheetDraft"("teacherId", "updatedAt");
CREATE INDEX IF NOT EXISTS "WorksheetDraft_tenantId_gradeLevel_idx" ON "WorksheetDraft"("tenantId", "gradeLevel");
CREATE UNIQUE INDEX IF NOT EXISTS "WorksheetQuestion_worksheetDraftId_position_key" ON "WorksheetQuestion"("worksheetDraftId", "position");
CREATE INDEX IF NOT EXISTS "WorksheetQuestion_worksheetDraftId_position_idx" ON "WorksheetQuestion"("worksheetDraftId", "position");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'WorksheetDraft_tenantId_fkey'
  ) THEN
    ALTER TABLE "WorksheetDraft" ADD CONSTRAINT "WorksheetDraft_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'WorksheetDraft_classId_fkey'
  ) THEN
    ALTER TABLE "WorksheetDraft" ADD CONSTRAINT "WorksheetDraft_classId_fkey" FOREIGN KEY ("classId") REFERENCES "TeacherClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'WorksheetDraft_teacherId_fkey'
  ) THEN
    ALTER TABLE "WorksheetDraft" ADD CONSTRAINT "WorksheetDraft_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'WorksheetQuestion_worksheetDraftId_fkey'
  ) THEN
    ALTER TABLE "WorksheetQuestion" ADD CONSTRAINT "WorksheetQuestion_worksheetDraftId_fkey" FOREIGN KEY ("worksheetDraftId") REFERENCES "WorksheetDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ClassAssignment_worksheetDraftId_fkey'
  ) THEN
    ALTER TABLE "ClassAssignment" ADD CONSTRAINT "ClassAssignment_worksheetDraftId_fkey" FOREIGN KEY ("worksheetDraftId") REFERENCES "WorksheetDraft"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
