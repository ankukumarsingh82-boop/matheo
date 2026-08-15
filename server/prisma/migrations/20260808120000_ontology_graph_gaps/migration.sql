-- Missing skill↔misc/strength edges inferred from question-level mastery fallbacks

CREATE TYPE "OntologyGraphGapStatus" AS ENUM ('OPEN', 'PROMOTED', 'RESOLVED', 'DISMISSED');
CREATE TYPE "OntologyGraphGapEvidenceKind" AS ENUM ('MISCONCEPTION', 'STRENGTH');
CREATE TYPE "OntologyGraphGapSuggestedAction" AS ENUM ('LINK_EXISTING_SKILL', 'CREATE_SKILL');

CREATE TABLE "ontology_graph_gaps" (
    "id" TEXT NOT NULL,
    "concept_id" TEXT NOT NULL,
    "evidence_kind" "OntologyGraphGapEvidenceKind" NOT NULL,
    "evidence_id" TEXT NOT NULL,
    "suggested_skill_id" TEXT,
    "suggested_action" "OntologyGraphGapSuggestedAction" NOT NULL,
    "occurrence_count" INTEGER NOT NULL DEFAULT 1,
    "last_submission_id" TEXT,
    "last_attempt_id" TEXT,
    "last_question_number" TEXT,
    "sample_prompt" TEXT,
    "sample_rationale" TEXT,
    "status" "OntologyGraphGapStatus" NOT NULL DEFAULT 'OPEN',
    "review_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ontology_graph_gaps_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ontology_graph_gaps_concept_id_evidence_kind_evidence_id_key" ON "ontology_graph_gaps"("concept_id", "evidence_kind", "evidence_id");
CREATE INDEX "ontology_graph_gaps_status_occurrence_count_idx" ON "ontology_graph_gaps"("status", "occurrence_count");
CREATE INDEX "ontology_graph_gaps_last_submission_id_idx" ON "ontology_graph_gaps"("last_submission_id");

ALTER TABLE "ontology_graph_gaps" ADD CONSTRAINT "ontology_graph_gaps_concept_id_fkey" FOREIGN KEY ("concept_id") REFERENCES "ontology_concepts"("concept_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_graph_gaps" ADD CONSTRAINT "ontology_graph_gaps_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "ontology_tag_review"("id") ON DELETE SET NULL ON UPDATE CASCADE;
