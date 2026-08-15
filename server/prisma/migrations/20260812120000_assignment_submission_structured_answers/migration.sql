-- Persist optional student UI answers (MCQ selections) on homework submissions.

ALTER TABLE "AssignmentSubmission" ADD COLUMN IF NOT EXISTS "structuredAnswers" JSONB;
