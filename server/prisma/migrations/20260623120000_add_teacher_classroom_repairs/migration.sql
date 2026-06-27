DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ClassEnrollmentStatus') THEN
    CREATE TYPE "ClassEnrollmentStatus" AS ENUM ('ACTIVE', 'ARCHIVED');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'KnowledgeSourceKind') THEN
    CREATE TYPE "KnowledgeSourceKind" AS ENUM (
      'GLOBAL_CURRICULUM',
      'NCERT',
      'NCERT_EXEMPLAR',
      'TEACHER_NOTE',
      'TEACHER_PDF',
      'TEACHER_LINK'
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'KnowledgeSourceScope') THEN
    CREATE TYPE "KnowledgeSourceScope" AS ENUM ('GLOBAL', 'TENANT', 'CLASS', 'TEACHER_PRIVATE');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AssignmentKind') THEN
    CREATE TYPE "AssignmentKind" AS ENUM ('TEXT', 'PDF', 'MIXED');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AssignmentStatus') THEN
    CREATE TYPE "AssignmentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AssignmentSubmissionStatus') THEN
    CREATE TYPE "AssignmentSubmissionStatus" AS ENUM ('NOT_STARTED', 'SUBMITTED', 'GRADED', 'RETURNED');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AnswerCopyKind') THEN
    CREATE TYPE "AnswerCopyKind" AS ENUM ('PDF', 'IMAGE', 'TEXT', 'OCR_TEXT');
  END IF;
END $$;

ALTER TYPE "ErrorCode" ADD VALUE IF NOT EXISTS 'QUESTION_COPY';
ALTER TYPE "ErrorCode" ADD VALUE IF NOT EXISTS 'MISINTERPRETATION';
ALTER TYPE "ErrorCode" ADD VALUE IF NOT EXISTS 'MISSING_THEOREM';
ALTER TYPE "ErrorCode" ADD VALUE IF NOT EXISTS 'NOTATION';
ALTER TYPE "ErrorCode" ADD VALUE IF NOT EXISTS 'INCOMPLETE_REASONING';
ALTER TYPE "ErrorCode" ADD VALUE IF NOT EXISTS 'DIAGRAM_READ';

CREATE TABLE IF NOT EXISTS "TeacherClass" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "teacherId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "subject" TEXT NOT NULL DEFAULT 'math',
  "gradeLevel" "GradeLevel",
  "section" TEXT,
  "description" TEXT,
  "joinCode" TEXT,
  "joinCodeEnabled" BOOLEAN NOT NULL DEFAULT true,
  "joinCodeExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "archivedAt" TIMESTAMP(3),
  CONSTRAINT "TeacherClass_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "TeacherClass" ADD COLUMN IF NOT EXISTS "joinCode" TEXT;
ALTER TABLE "TeacherClass" ADD COLUMN IF NOT EXISTS "joinCodeEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "TeacherClass" ADD COLUMN IF NOT EXISTS "joinCodeExpiresAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "ClassEnrollment" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "status" "ClassEnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" TIMESTAMP(3),
  CONSTRAINT "ClassEnrollment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ClassKnowledgeItem" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "classId" TEXT,
  "createdById" TEXT,
  "kind" "KnowledgeSourceKind" NOT NULL,
  "scope" "KnowledgeSourceScope" NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "subject" TEXT NOT NULL DEFAULT 'math',
  "gradeLevel" "GradeLevel",
  "chapter" TEXT,
  "topic" TEXT,
  "sourceLabel" TEXT,
  "fileUrl" TEXT,
  "fileName" TEXT,
  "mimeType" TEXT,
  "textContent" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClassKnowledgeItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ClassAssignment" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "classId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "instructions" TEXT NOT NULL,
  "kind" "AssignmentKind" NOT NULL DEFAULT 'TEXT',
  "status" "AssignmentStatus" NOT NULL DEFAULT 'DRAFT',
  "fileUrl" TEXT,
  "fileName" TEXT,
  "mimeType" TEXT,
  "totalMarks" DOUBLE PRECISION,
  "dueAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClassAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AssignmentSubmission" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "status" "AssignmentSubmissionStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "answerText" TEXT,
  "marksScored" DOUBLE PRECISION,
  "maxMarks" DOUBLE PRECISION,
  "gradedById" TEXT,
  "teacherNote" TEXT,
  "submittedAt" TIMESTAMP(3),
  "gradedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssignmentSubmission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StudentAnswerCopy" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT,
  "attemptId" TEXT,
  "uploadedById" TEXT,
  "kind" "AnswerCopyKind" NOT NULL,
  "fileUrl" TEXT,
  "fileName" TEXT,
  "mimeType" TEXT,
  "textContent" TEXT,
  "ocrText" TEXT,
  "pageCount" INTEGER,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentAnswerCopy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ClassAnnouncement" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "teacherId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "pinned" BOOLEAN NOT NULL DEFAULT false,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClassAnnouncement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TeacherClass_joinCode_key" ON "TeacherClass"("joinCode");
CREATE INDEX IF NOT EXISTS "TeacherClass_tenantId_gradeLevel_idx" ON "TeacherClass"("tenantId", "gradeLevel");
CREATE INDEX IF NOT EXISTS "TeacherClass_teacherId_archivedAt_idx" ON "TeacherClass"("teacherId", "archivedAt");

CREATE UNIQUE INDEX IF NOT EXISTS "ClassEnrollment_classId_studentId_key" ON "ClassEnrollment"("classId", "studentId");
CREATE INDEX IF NOT EXISTS "ClassEnrollment_studentId_status_idx" ON "ClassEnrollment"("studentId", "status");
CREATE INDEX IF NOT EXISTS "ClassEnrollment_classId_status_idx" ON "ClassEnrollment"("classId", "status");

CREATE INDEX IF NOT EXISTS "ClassKnowledgeItem_scope_kind_idx" ON "ClassKnowledgeItem"("scope", "kind");
CREATE INDEX IF NOT EXISTS "ClassKnowledgeItem_tenantId_gradeLevel_idx" ON "ClassKnowledgeItem"("tenantId", "gradeLevel");
CREATE INDEX IF NOT EXISTS "ClassKnowledgeItem_classId_createdAt_idx" ON "ClassKnowledgeItem"("classId", "createdAt");
CREATE INDEX IF NOT EXISTS "ClassKnowledgeItem_createdById_createdAt_idx" ON "ClassKnowledgeItem"("createdById", "createdAt");

CREATE INDEX IF NOT EXISTS "ClassAssignment_tenantId_status_dueAt_idx" ON "ClassAssignment"("tenantId", "status", "dueAt");
CREATE INDEX IF NOT EXISTS "ClassAssignment_classId_status_dueAt_idx" ON "ClassAssignment"("classId", "status", "dueAt");
CREATE INDEX IF NOT EXISTS "ClassAssignment_createdById_createdAt_idx" ON "ClassAssignment"("createdById", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "AssignmentSubmission_assignmentId_studentId_key" ON "AssignmentSubmission"("assignmentId", "studentId");
CREATE INDEX IF NOT EXISTS "AssignmentSubmission_studentId_submittedAt_idx" ON "AssignmentSubmission"("studentId", "submittedAt");
CREATE INDEX IF NOT EXISTS "AssignmentSubmission_assignmentId_status_idx" ON "AssignmentSubmission"("assignmentId", "status");

CREATE INDEX IF NOT EXISTS "StudentAnswerCopy_submissionId_idx" ON "StudentAnswerCopy"("submissionId");
CREATE INDEX IF NOT EXISTS "StudentAnswerCopy_attemptId_idx" ON "StudentAnswerCopy"("attemptId");
CREATE INDEX IF NOT EXISTS "StudentAnswerCopy_uploadedById_createdAt_idx" ON "StudentAnswerCopy"("uploadedById", "createdAt");

CREATE INDEX IF NOT EXISTS "ClassAnnouncement_classId_pinned_publishedAt_idx" ON "ClassAnnouncement"("classId", "pinned", "publishedAt");
CREATE INDEX IF NOT EXISTS "ClassAnnouncement_teacherId_createdAt_idx" ON "ClassAnnouncement"("teacherId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TeacherClass_tenantId_fkey') THEN
    ALTER TABLE "TeacherClass"
      ADD CONSTRAINT "TeacherClass_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TeacherClass_teacherId_fkey') THEN
    ALTER TABLE "TeacherClass"
      ADD CONSTRAINT "TeacherClass_teacherId_fkey"
      FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassEnrollment_classId_fkey') THEN
    ALTER TABLE "ClassEnrollment"
      ADD CONSTRAINT "ClassEnrollment_classId_fkey"
      FOREIGN KEY ("classId") REFERENCES "TeacherClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassEnrollment_studentId_fkey') THEN
    ALTER TABLE "ClassEnrollment"
      ADD CONSTRAINT "ClassEnrollment_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassKnowledgeItem_tenantId_fkey') THEN
    ALTER TABLE "ClassKnowledgeItem"
      ADD CONSTRAINT "ClassKnowledgeItem_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassKnowledgeItem_classId_fkey') THEN
    ALTER TABLE "ClassKnowledgeItem"
      ADD CONSTRAINT "ClassKnowledgeItem_classId_fkey"
      FOREIGN KEY ("classId") REFERENCES "TeacherClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassKnowledgeItem_createdById_fkey') THEN
    ALTER TABLE "ClassKnowledgeItem"
      ADD CONSTRAINT "ClassKnowledgeItem_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassAssignment_tenantId_fkey') THEN
    ALTER TABLE "ClassAssignment"
      ADD CONSTRAINT "ClassAssignment_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassAssignment_classId_fkey') THEN
    ALTER TABLE "ClassAssignment"
      ADD CONSTRAINT "ClassAssignment_classId_fkey"
      FOREIGN KEY ("classId") REFERENCES "TeacherClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassAssignment_createdById_fkey') THEN
    ALTER TABLE "ClassAssignment"
      ADD CONSTRAINT "ClassAssignment_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AssignmentSubmission_assignmentId_fkey') THEN
    ALTER TABLE "AssignmentSubmission"
      ADD CONSTRAINT "AssignmentSubmission_assignmentId_fkey"
      FOREIGN KEY ("assignmentId") REFERENCES "ClassAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AssignmentSubmission_studentId_fkey') THEN
    ALTER TABLE "AssignmentSubmission"
      ADD CONSTRAINT "AssignmentSubmission_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StudentAnswerCopy_submissionId_fkey') THEN
    ALTER TABLE "StudentAnswerCopy"
      ADD CONSTRAINT "StudentAnswerCopy_submissionId_fkey"
      FOREIGN KEY ("submissionId") REFERENCES "AssignmentSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StudentAnswerCopy_attemptId_fkey') THEN
    ALTER TABLE "StudentAnswerCopy"
      ADD CONSTRAINT "StudentAnswerCopy_attemptId_fkey"
      FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StudentAnswerCopy_uploadedById_fkey') THEN
    ALTER TABLE "StudentAnswerCopy"
      ADD CONSTRAINT "StudentAnswerCopy_uploadedById_fkey"
      FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassAnnouncement_classId_fkey') THEN
    ALTER TABLE "ClassAnnouncement"
      ADD CONSTRAINT "ClassAnnouncement_classId_fkey"
      FOREIGN KEY ("classId") REFERENCES "TeacherClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClassAnnouncement_teacherId_fkey') THEN
    ALTER TABLE "ClassAnnouncement"
      ADD CONSTRAINT "ClassAnnouncement_teacherId_fkey"
      FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
