-- Principal role, unassigned class pool, and principal action audit log.

ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'PRINCIPAL';

ALTER TABLE "TeacherClass" DROP CONSTRAINT IF EXISTS "TeacherClass_teacherId_fkey";

ALTER TABLE "TeacherClass" ALTER COLUMN "teacherId" DROP NOT NULL;

ALTER TABLE "TeacherClass"
  ADD CONSTRAINT "TeacherClass_teacherId_fkey"
  FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TYPE "PrincipalAction" AS ENUM (
  'IMPERSONATE_START',
  'CLASS_ASSIGN',
  'CLASS_UNASSIGN',
  'TEACHER_REMOVE',
  'STUDENT_ADD',
  'STUDENT_DETACH'
);

CREATE TABLE "PrincipalActionLog" (
  "id" TEXT NOT NULL,
  "principalId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "action" "PrincipalAction" NOT NULL,
  "targetUserId" TEXT,
  "targetClassId" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PrincipalActionLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PrincipalActionLog_tenantId_createdAt_idx"
  ON "PrincipalActionLog"("tenantId", "createdAt");

CREATE INDEX "PrincipalActionLog_principalId_createdAt_idx"
  ON "PrincipalActionLog"("principalId", "createdAt");
