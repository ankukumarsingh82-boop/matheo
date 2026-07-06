-- CreateEnum
CREATE TYPE "AssessmentType" AS ENUM ('CHAPTER_TEST', 'WEEKLY_ADAPTIVE');

-- CreateEnum
CREATE TYPE "AssessmentStatus" AS ENUM ('GENERATED', 'IN_PROGRESS', 'SUBMITTED', 'GRADED', 'INSUFFICIENT_DATA');

-- AlterEnum
ALTER TYPE "SessionContext" ADD VALUE 'ASSESSMENT';

-- CreateTable
CREATE TABLE "AssessmentSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT,
    "assessmentType" "AssessmentType" NOT NULL,
    "chapterCode" TEXT,
    "classLevel" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "questionCount" INTEGER NOT NULL,
    "adaptiveBasis" JSONB NOT NULL DEFAULT '{}',
    "revisionFocus" JSONB NOT NULL DEFAULT '[]',
    "status" "AssessmentStatus" NOT NULL DEFAULT 'GENERATED',
    "timedMode" BOOLEAN NOT NULL DEFAULT true,
    "timeLimitSec" INTEGER NOT NULL,
    "insufficientData" BOOLEAN NOT NULL DEFAULT false,
    "isoWeek" TEXT,
    "weekStart" DATE,
    "startedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "gradedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssessmentSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentQuestion" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "questionIndex" INTEGER NOT NULL,
    "sourceQuestionId" TEXT NOT NULL,
    "problemId" TEXT,
    "questionType" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "answer" TEXT,
    "options" JSONB,
    "difficultyLevel" INTEGER NOT NULL DEFAULT 3,
    "conceptCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "estimatedTimeSec" INTEGER NOT NULL DEFAULT 60,
    "hints" JSONB NOT NULL DEFAULT '[]',
    "solution" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssessmentQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentResult" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "maxScore" INTEGER NOT NULL,
    "accuracyPct" DOUBLE PRECISION NOT NULL,
    "durationSec" INTEGER NOT NULL,
    "overTimeSec" INTEGER NOT NULL DEFAULT 0,
    "questionsAttempted" INTEGER NOT NULL,
    "questionsSkipped" INTEGER NOT NULL DEFAULT 0,
    "easyCorrect" INTEGER NOT NULL DEFAULT 0,
    "mediumCorrect" INTEGER NOT NULL DEFAULT 0,
    "hardCorrect" INTEGER NOT NULL DEFAULT 0,
    "conceptScores" JSONB NOT NULL DEFAULT '{}',
    "errorBreakdown" JSONB NOT NULL DEFAULT '{}',
    "confidenceGap" DOUBLE PRECISION,
    "firstAttemptScore" INTEGER NOT NULL,
    "bestScore" INTEGER NOT NULL,
    "gradingSource" TEXT NOT NULL DEFAULT 'rule',
    "gradedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssessmentResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningEvent_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Attempt" ADD COLUMN     "assessmentSessionId" TEXT,
ADD COLUMN     "assessmentQuestionId" TEXT,
ADD COLUMN     "questionIndex" INTEGER,
ADD COLUMN     "attemptNo" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "answerChangedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "skipped" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "markedForReview" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "AssessmentSession_userId_createdAt_idx" ON "AssessmentSession"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AssessmentSession_userId_assessmentType_status_idx" ON "AssessmentSession"("userId", "assessmentType", "status");

-- CreateIndex
CREATE INDEX "AssessmentSession_tenantId_createdAt_idx" ON "AssessmentSession"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentQuestion_sessionId_questionIndex_key" ON "AssessmentQuestion"("sessionId", "questionIndex");

-- CreateIndex
CREATE INDEX "AssessmentQuestion_sessionId_idx" ON "AssessmentQuestion"("sessionId");

-- CreateIndex
CREATE INDEX "AssessmentQuestion_problemId_idx" ON "AssessmentQuestion"("problemId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentResult_sessionId_key" ON "AssessmentResult"("sessionId");

-- CreateIndex
CREATE INDEX "AssessmentResult_userId_gradedAt_idx" ON "AssessmentResult"("userId", "gradedAt");

-- CreateIndex
CREATE INDEX "LearningEvent_userId_createdAt_idx" ON "LearningEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "LearningEvent_entityType_entityId_idx" ON "LearningEvent"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "LearningEvent_eventType_createdAt_idx" ON "LearningEvent"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "Attempt_assessmentSessionId_questionIndex_idx" ON "Attempt"("assessmentSessionId", "questionIndex");

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_assessmentSessionId_fkey" FOREIGN KEY ("assessmentSessionId") REFERENCES "AssessmentSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_assessmentQuestionId_fkey" FOREIGN KEY ("assessmentQuestionId") REFERENCES "AssessmentQuestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentSession" ADD CONSTRAINT "AssessmentSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentQuestion" ADD CONSTRAINT "AssessmentQuestion_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AssessmentSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentQuestion" ADD CONSTRAINT "AssessmentQuestion_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentResult" ADD CONSTRAINT "AssessmentResult_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AssessmentSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentResult" ADD CONSTRAINT "AssessmentResult_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningEvent" ADD CONSTRAINT "LearningEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
