-- Extend LearningEvent for full memory pipeline
ALTER TABLE "LearningEvent" ADD COLUMN IF NOT EXISTS "tenantId" TEXT;
ALTER TABLE "LearningEvent" ADD COLUMN IF NOT EXISTS "conceptId" TEXT;
ALTER TABLE "LearningEvent" ADD COLUMN IF NOT EXISTS "sessionId" TEXT;
ALTER TABLE "LearningEvent" ADD COLUMN IF NOT EXISTS "deviceType" TEXT;
ALTER TABLE "LearningEvent" ADD COLUMN IF NOT EXISTS "eventTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "LearningEvent" ALTER COLUMN "entityType" DROP NOT NULL;
ALTER TABLE "LearningEvent" ALTER COLUMN "entityId" DROP NOT NULL;

CREATE INDEX IF NOT EXISTS "LearningEvent_userId_eventTime_idx" ON "LearningEvent"("userId", "eventTime");
CREATE INDEX IF NOT EXISTS "LearningEvent_conceptId_eventTime_idx" ON "LearningEvent"("conceptId", "eventTime");

ALTER TABLE "LearningEvent" DROP CONSTRAINT IF EXISTS "LearningEvent_conceptId_fkey";
ALTER TABLE "LearningEvent" ADD CONSTRAINT "LearningEvent_conceptId_fkey"
  FOREIGN KEY ("conceptId") REFERENCES "Concept"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ConceptEvidence
CREATE TABLE "ConceptEvidence" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conceptId" TEXT NOT NULL,
    "evidenceType" TEXT NOT NULL,
    "sourceEventId" TEXT,
    "sourceEntityType" TEXT,
    "sourceEntityId" TEXT,
    "signal" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConceptEvidence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConceptEvidence_userId_conceptId_createdAt_idx" ON "ConceptEvidence"("userId", "conceptId", "createdAt");
CREATE INDEX "ConceptEvidence_sourceEntityType_sourceEntityId_idx" ON "ConceptEvidence"("sourceEntityType", "sourceEntityId");
CREATE INDEX "ConceptEvidence_evidenceType_createdAt_idx" ON "ConceptEvidence"("evidenceType", "createdAt");

ALTER TABLE "ConceptEvidence" ADD CONSTRAINT "ConceptEvidence_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConceptEvidence" ADD CONSTRAINT "ConceptEvidence_conceptId_fkey"
  FOREIGN KEY ("conceptId") REFERENCES "Concept"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- DoubtThread + DoubtMessage
CREATE TABLE "DoubtThread" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conceptId" TEXT,
    "subject" TEXT NOT NULL DEFAULT 'math',
    "doubtType" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "urgency" TEXT,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'math_helper',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DoubtThread_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DoubtThread_userId_createdAt_idx" ON "DoubtThread"("userId", "createdAt");
CREATE INDEX "DoubtThread_conceptId_idx" ON "DoubtThread"("conceptId");

ALTER TABLE "DoubtThread" ADD CONSTRAINT "DoubtThread_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DoubtThread" ADD CONSTRAINT "DoubtThread_conceptId_fkey"
  FOREIGN KEY ("conceptId") REFERENCES "Concept"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "DoubtMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DoubtMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DoubtMessage_threadId_createdAt_idx" ON "DoubtMessage"("threadId", "createdAt");

ALTER TABLE "DoubtMessage" ADD CONSTRAINT "DoubtMessage_threadId_fkey"
  FOREIGN KEY ("threadId") REFERENCES "DoubtThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- StudentPreference
CREATE TABLE "StudentPreference" (
    "userId" TEXT NOT NULL,
    "preferenceKey" TEXT NOT NULL,
    "preferenceValue" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "source" TEXT NOT NULL DEFAULT 'inferred',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StudentPreference_pkey" PRIMARY KEY ("userId", "preferenceKey")
);

ALTER TABLE "StudentPreference" ADD CONSTRAINT "StudentPreference_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- MemorySummary
CREATE TABLE "MemorySummary" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "summaryType" TEXT NOT NULL,
    "summaryText" TEXT NOT NULL,
    "timeWindowStart" TIMESTAMP(3),
    "timeWindowEnd" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MemorySummary_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MemorySummary_userId_summaryType_createdAt_idx" ON "MemorySummary"("userId", "summaryType", "createdAt");

ALTER TABLE "MemorySummary" ADD CONSTRAINT "MemorySummary_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ConceptRelationship (graph adjacency)
CREATE TABLE "ConceptRelationship" (
    "id" TEXT NOT NULL,
    "fromConceptId" TEXT NOT NULL,
    "toConceptId" TEXT NOT NULL,
    "relationshipType" TEXT NOT NULL DEFAULT 'PREREQUISITE_OF',
    "strength" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConceptRelationship_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ConceptRelationship_fromConceptId_toConceptId_relationshipType_key"
  ON "ConceptRelationship"("fromConceptId", "toConceptId", "relationshipType");
CREATE INDEX "ConceptRelationship_toConceptId_idx" ON "ConceptRelationship"("toConceptId");

ALTER TABLE "ConceptRelationship" ADD CONSTRAINT "ConceptRelationship_fromConceptId_fkey"
  FOREIGN KEY ("fromConceptId") REFERENCES "Concept"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConceptRelationship" ADD CONSTRAINT "ConceptRelationship_toConceptId_fkey"
  FOREIGN KEY ("toConceptId") REFERENCES "Concept"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- pgvector memory chunks
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS "doubt_memory_chunks" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "thread_id" TEXT REFERENCES "DoubtThread"("id") ON DELETE SET NULL,
    "concept_id" TEXT REFERENCES "Concept"("id") ON DELETE SET NULL,
    "content" TEXT NOT NULL,
    "chunk_type" TEXT NOT NULL,
    "embedding" vector(1536),
    "source_event_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "doubt_memory_chunks_user_id_idx" ON "doubt_memory_chunks"("user_id");

CREATE TABLE IF NOT EXISTS "student_memory_chunks" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "concept_id" TEXT REFERENCES "Concept"("id") ON DELETE SET NULL,
    "content" TEXT NOT NULL,
    "chunk_type" TEXT NOT NULL,
    "embedding" vector(1536),
    "source_event_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "student_memory_chunks_user_id_idx" ON "student_memory_chunks"("user_id");
