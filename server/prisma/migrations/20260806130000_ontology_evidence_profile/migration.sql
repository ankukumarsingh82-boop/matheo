-- Vedora ontology catalog + evidence-linked student profile

CREATE TYPE "OntologyBucketType" AS ENUM ('CONCEPT', 'SKILL', 'MISCONCEPTION', 'STRENGTH');
CREATE TYPE "OntologyEvidencePolarity" AS ENUM ('support', 'refute');
CREATE TYPE "OntologyTagReviewStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'EDITED');
CREATE TYPE "MisconceptionActivationStatus" AS ENUM ('ACTIVE', 'IMPROVING', 'RESOLVED');

CREATE TABLE "ontology_chapters" (
    "chapter_code" TEXT NOT NULL,
    "title_en" TEXT NOT NULL,
    "grade" INTEGER NOT NULL,
    "ncert_class" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "cognitive_load" INTEGER,
    "estimated_min" INTEGER,
    "big_idea_en" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    CONSTRAINT "ontology_chapters_pkey" PRIMARY KEY ("chapter_code")
);

CREATE TABLE "ontology_concepts" (
    "concept_id" TEXT NOT NULL,
    "concept_code" TEXT NOT NULL,
    "concept_name" TEXT NOT NULL,
    "description" TEXT,
    "chapter_code" TEXT,
    "grade" INTEGER,
    "difficulty" TEXT,
    "importance_weight" DOUBLE PRECISION,
    "bloom_level" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "aliases" TEXT,
    CONSTRAINT "ontology_concepts_pkey" PRIMARY KEY ("concept_id")
);

CREATE UNIQUE INDEX "ontology_concepts_concept_code_key" ON "ontology_concepts"("concept_code");
CREATE INDEX "ontology_concepts_chapter_code_idx" ON "ontology_concepts"("chapter_code");

CREATE TABLE "ontology_learning_outcomes" (
    "lo_id" TEXT NOT NULL,
    "lo_code" TEXT NOT NULL,
    "concept_id" TEXT NOT NULL,
    "concept_code" TEXT NOT NULL,
    "lo_statement" TEXT NOT NULL,
    "bloom_level" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    CONSTRAINT "ontology_learning_outcomes_pkey" PRIMARY KEY ("lo_id")
);

CREATE UNIQUE INDEX "ontology_learning_outcomes_lo_code_key" ON "ontology_learning_outcomes"("lo_code");
CREATE INDEX "ontology_learning_outcomes_concept_id_idx" ON "ontology_learning_outcomes"("concept_id");

CREATE TABLE "ontology_skills" (
    "skill_id" TEXT NOT NULL,
    "skill_code" TEXT NOT NULL,
    "skill_name" TEXT NOT NULL,
    "lo_id" TEXT NOT NULL,
    "lo_code" TEXT NOT NULL,
    "concept_id" TEXT NOT NULL,
    "concept_code" TEXT NOT NULL,
    "difficulty" TEXT,
    "learning_outcome_text" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    CONSTRAINT "ontology_skills_pkey" PRIMARY KEY ("skill_id")
);

CREATE UNIQUE INDEX "ontology_skills_skill_code_key" ON "ontology_skills"("skill_code");
CREATE INDEX "ontology_skills_concept_id_idx" ON "ontology_skills"("concept_id");
CREATE INDEX "ontology_skills_lo_id_idx" ON "ontology_skills"("lo_id");

CREATE TABLE "ontology_misconceptions" (
    "misconception_id" TEXT NOT NULL,
    "misconception_code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "severity_default" TEXT,
    "maps_to_error_code" TEXT,
    "source" TEXT,
    "aliases" TEXT,
    "embedding_text" TEXT,
    "first_seen_chapters" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    CONSTRAINT "ontology_misconceptions_pkey" PRIMARY KEY ("misconception_id")
);

CREATE UNIQUE INDEX "ontology_misconceptions_misconception_code_key" ON "ontology_misconceptions"("misconception_code");
CREATE INDEX "ontology_misconceptions_maps_to_error_code_idx" ON "ontology_misconceptions"("maps_to_error_code");

CREATE TABLE "ontology_strengths" (
    "strength_id" TEXT NOT NULL,
    "strength_code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "aliases" TEXT,
    "embedding_text" TEXT,
    "first_seen_chapters" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    CONSTRAINT "ontology_strengths_pkey" PRIMARY KEY ("strength_id")
);

CREATE UNIQUE INDEX "ontology_strengths_strength_code_key" ON "ontology_strengths"("strength_code");

CREATE TABLE "ontology_chapter_concepts" (
    "chapter_code" TEXT NOT NULL,
    "concept_id" TEXT NOT NULL,
    "concept_code" TEXT NOT NULL,
    "importance_weight" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "ontology_chapter_concepts_pkey" PRIMARY KEY ("chapter_code","concept_id")
);

CREATE TABLE "ontology_skill_misconceptions" (
    "skill_id" TEXT NOT NULL,
    "misconception_id" TEXT NOT NULL,
    CONSTRAINT "ontology_skill_misconceptions_pkey" PRIMARY KEY ("skill_id","misconception_id")
);

CREATE TABLE "ontology_skill_strengths" (
    "skill_id" TEXT NOT NULL,
    "strength_id" TEXT NOT NULL,
    CONSTRAINT "ontology_skill_strengths_pkey" PRIMARY KEY ("skill_id","strength_id")
);

CREATE TABLE "student_concept_mastery" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conceptId" TEXT NOT NULL,
    "mastery" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "supportCount" INTEGER NOT NULL DEFAULT 0,
    "refuteCount" INTEGER NOT NULL DEFAULT 0,
    "lastReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "student_concept_mastery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_concept_mastery_userId_conceptId_key" ON "student_concept_mastery"("userId", "conceptId");
CREATE INDEX "student_concept_mastery_userId_mastery_idx" ON "student_concept_mastery"("userId", "mastery");

CREATE TABLE "student_skill_mastery" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "mastery" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "lastReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "student_skill_mastery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_skill_mastery_userId_skillId_key" ON "student_skill_mastery"("userId", "skillId");
CREATE INDEX "student_skill_mastery_userId_mastery_idx" ON "student_skill_mastery"("userId", "mastery");

CREATE TABLE "student_misconception_state" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "misconceptionId" TEXT NOT NULL,
    "activation" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "status" "MisconceptionActivationStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "student_misconception_state_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_misconception_state_userId_misconceptionId_key" ON "student_misconception_state"("userId", "misconceptionId");
CREATE INDEX "student_misconception_state_userId_status_idx" ON "student_misconception_state"("userId", "status");

CREATE TABLE "student_strength_state" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "strengthId" TEXT NOT NULL,
    "activation" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "lastReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "student_strength_state_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_strength_state_userId_strengthId_key" ON "student_strength_state"("userId", "strengthId");
CREATE INDEX "student_strength_state_userId_activation_idx" ON "student_strength_state"("userId", "activation");

CREATE TABLE "student_ontology_evidence_link" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "attemptId" TEXT,
    "submissionId" TEXT,
    "worksheetQuestionId" TEXT,
    "seoIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "conceptId" TEXT,
    "skillId" TEXT,
    "misconceptionId" TEXT,
    "strengthId" TEXT,
    "polarity" "OntologyEvidencePolarity" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "deltaHint" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reasonCode" TEXT NOT NULL,
    "reasonText" TEXT NOT NULL,
    "difficulty" TEXT,
    "bloomLevel" TEXT,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "applied" BOOLEAN NOT NULL DEFAULT false,
    "classifierVersion" TEXT NOT NULL DEFAULT 'ontology-tagger@1',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "student_ontology_evidence_link_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "student_ontology_evidence_link_userId_createdAt_idx" ON "student_ontology_evidence_link"("userId", "createdAt");
CREATE INDEX "student_ontology_evidence_link_attemptId_idx" ON "student_ontology_evidence_link"("attemptId");
CREATE INDEX "student_ontology_evidence_link_submissionId_idx" ON "student_ontology_evidence_link"("submissionId");
CREATE INDEX "student_ontology_evidence_link_needsReview_applied_idx" ON "student_ontology_evidence_link"("needsReview", "applied");

CREATE TABLE "student_bucket_delta" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bucketType" "OntologyBucketType" NOT NULL,
    "bucketId" TEXT NOT NULL,
    "beforeValue" DOUBLE PRECISION NOT NULL,
    "afterValue" DOUBLE PRECISION NOT NULL,
    "delta" DOUBLE PRECISION NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "reasonText" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "evidenceLinkIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "attemptId" TEXT,
    "submissionId" TEXT,
    "difficulty" TEXT,
    "bloomLevel" TEXT,
    "modelVersion" TEXT NOT NULL DEFAULT 'ontology-mastery@1',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "student_bucket_delta_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "student_bucket_delta_userId_bucketType_createdAt_idx" ON "student_bucket_delta"("userId", "bucketType", "createdAt");
CREATE INDEX "student_bucket_delta_attemptId_idx" ON "student_bucket_delta"("attemptId");

CREATE TABLE "ontology_tag_review" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "attemptId" TEXT,
    "submissionId" TEXT,
    "proposedJson" JSONB NOT NULL,
    "status" "OntologyTagReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewerNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ontology_tag_review_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ontology_tag_review_status_createdAt_idx" ON "ontology_tag_review"("status", "createdAt");
CREATE INDEX "ontology_tag_review_userId_status_idx" ON "ontology_tag_review"("userId", "status");

ALTER TABLE "ontology_concepts" ADD CONSTRAINT "ontology_concepts_chapter_code_fkey" FOREIGN KEY ("chapter_code") REFERENCES "ontology_chapters"("chapter_code") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ontology_learning_outcomes" ADD CONSTRAINT "ontology_learning_outcomes_concept_id_fkey" FOREIGN KEY ("concept_id") REFERENCES "ontology_concepts"("concept_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_skills" ADD CONSTRAINT "ontology_skills_lo_id_fkey" FOREIGN KEY ("lo_id") REFERENCES "ontology_learning_outcomes"("lo_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_skills" ADD CONSTRAINT "ontology_skills_concept_id_fkey" FOREIGN KEY ("concept_id") REFERENCES "ontology_concepts"("concept_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_chapter_concepts" ADD CONSTRAINT "ontology_chapter_concepts_chapter_code_fkey" FOREIGN KEY ("chapter_code") REFERENCES "ontology_chapters"("chapter_code") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_chapter_concepts" ADD CONSTRAINT "ontology_chapter_concepts_concept_id_fkey" FOREIGN KEY ("concept_id") REFERENCES "ontology_concepts"("concept_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_skill_misconceptions" ADD CONSTRAINT "ontology_skill_misconceptions_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "ontology_skills"("skill_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_skill_misconceptions" ADD CONSTRAINT "ontology_skill_misconceptions_misconception_id_fkey" FOREIGN KEY ("misconception_id") REFERENCES "ontology_misconceptions"("misconception_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_skill_strengths" ADD CONSTRAINT "ontology_skill_strengths_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "ontology_skills"("skill_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_skill_strengths" ADD CONSTRAINT "ontology_skill_strengths_strength_id_fkey" FOREIGN KEY ("strength_id") REFERENCES "ontology_strengths"("strength_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_concept_mastery" ADD CONSTRAINT "student_concept_mastery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_concept_mastery" ADD CONSTRAINT "student_concept_mastery_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "ontology_concepts"("concept_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_skill_mastery" ADD CONSTRAINT "student_skill_mastery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_skill_mastery" ADD CONSTRAINT "student_skill_mastery_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "ontology_skills"("skill_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_misconception_state" ADD CONSTRAINT "student_misconception_state_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_misconception_state" ADD CONSTRAINT "student_misconception_state_misconceptionId_fkey" FOREIGN KEY ("misconceptionId") REFERENCES "ontology_misconceptions"("misconception_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_strength_state" ADD CONSTRAINT "student_strength_state_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_strength_state" ADD CONSTRAINT "student_strength_state_strengthId_fkey" FOREIGN KEY ("strengthId") REFERENCES "ontology_strengths"("strength_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_ontology_evidence_link" ADD CONSTRAINT "student_ontology_evidence_link_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_bucket_delta" ADD CONSTRAINT "student_bucket_delta_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_tag_review" ADD CONSTRAINT "ontology_tag_review_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
