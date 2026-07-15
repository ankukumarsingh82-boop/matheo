-- Universal Homework Evidence — post-grade smoke checklist
-- Replace <SUBMISSION_ID> after an AI-graded homework completes.

-- 1) Full evidence envelope on attempt
SELECT id, context, "performanceRatio", "extractionConfidence",
       "observationPayload"->>'schemaVersion' AS schema_version,
       jsonb_array_length(COALESCE("observationPayload"->'observations', '[]'::jsonb)) AS obs_in_payload
FROM "Attempt"
WHERE "assignmentSubmissionId" = '<SUBMISSION_ID>';
-- Expect: schema_version = homework-evidence@2, obs_in_payload >= 30

-- 2) Observation rows spanning all families
SELECT family, COUNT(*) AS n
FROM "StudentEvidenceObservation"
WHERE "submissionId" = '<SUBMISSION_ID>'
GROUP BY family
ORDER BY family;
-- Expect families: metadata, performance, process, reasoning, misconception,
-- cognitive, presentation, behavioral, ai_confidence, provenance, future_signal

-- 3) All 9 reasoning dimensions present
SELECT dimension, value, confidence
FROM "StudentEvidenceObservation"
WHERE "submissionId" = '<SUBMISSION_ID>'
  AND family = 'reasoning'
ORDER BY dimension;
-- Expect 9 rows (one per attempt × questions): problem_understanding … solution_quality

-- 4) Grades keep full envelope + attempt link
SELECT "questionNumber", "attemptId", "markingSchemaVersion",
       marking->>'schemaVersion' AS marking_schema
FROM "AssignmentQuestionGrade"
WHERE "submissionId" = '<SUBMISSION_ID>';
-- Expect attemptId NOT NULL, marking_schema = homework-evidence@2

-- 5) Re-grade idempotency: one attempt per question
SELECT "worksheetQuestionId", COUNT(*) AS attempts
FROM "Attempt"
WHERE "assignmentSubmissionId" = '<SUBMISSION_ID>'
GROUP BY "worksheetQuestionId"
HAVING COUNT(*) > 1;
-- Expect: 0 rows
