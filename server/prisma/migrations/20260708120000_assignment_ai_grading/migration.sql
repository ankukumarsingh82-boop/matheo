-- Assignment AI grading: per-question grades, grading setup snapshot, submission reports.

CREATE TYPE "AssignmentGradingStatus" AS ENUM ('NOT_SUBMITTED', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');

ALTER TABLE "ClassAssignment"
  ADD COLUMN "gradingEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "autoReleaseGrades" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "gradingSetup" JSONB;

ALTER TABLE "AssignmentSubmission"
  ADD COLUMN "gradingStatus" "AssignmentGradingStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
  ADD COLUMN "gradingSummary" JSONB,
  ADD COLUMN "studentReport" JSONB,
  ADD COLUMN "releasedToStudentAt" TIMESTAMP(3),
  ADD COLUMN "reviewedById" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3);

ALTER TABLE "AssignmentSubmission"
  ADD CONSTRAINT "AssignmentSubmission_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "AssignmentQuestionGrade" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "worksheetQuestionId" TEXT,
  "questionNumber" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "maxMarks" DOUBLE PRECISION NOT NULL,
  "awardedMarks" DOUBLE PRECISION,
  "extractedAnswer" TEXT,
  "studentWork" TEXT,
  "marking" JSONB,
  "confidence" DOUBLE PRECISION,
  "needsReview" BOOLEAN NOT NULL DEFAULT false,
  "gradedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "AssignmentQuestionGrade_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssignmentQuestionGrade_submissionId_questionNumber_idx"
  ON "AssignmentQuestionGrade"("submissionId", "questionNumber");
CREATE INDEX "AssignmentQuestionGrade_worksheetQuestionId_idx"
  ON "AssignmentQuestionGrade"("worksheetQuestionId");

ALTER TABLE "AssignmentQuestionGrade"
  ADD CONSTRAINT "AssignmentQuestionGrade_submissionId_fkey"
  FOREIGN KEY ("submissionId") REFERENCES "AssignmentSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssignmentQuestionGrade"
  ADD CONSTRAINT "AssignmentQuestionGrade_worksheetQuestionId_fkey"
  FOREIGN KEY ("worksheetQuestionId") REFERENCES "WorksheetQuestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
