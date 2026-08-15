-- SEO conceptId pointed at the legacy Concept table and was unused by the
-- ontology student-profile path (ontology concept IDs live on
-- student_ontology_evidence_link.conceptId instead).

DROP INDEX IF EXISTS "StudentEvidenceObservation_conceptId_createdAt_idx";

ALTER TABLE "StudentEvidenceObservation"
  DROP CONSTRAINT IF EXISTS "StudentEvidenceObservation_conceptId_fkey";

ALTER TABLE "StudentEvidenceObservation"
  DROP COLUMN IF EXISTS "conceptId";
