-- CreateTable
CREATE TABLE "WorksheetQuestionUsage" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorksheetQuestionUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorksheetQuestionUsage_questionId_usedAt_idx" ON "WorksheetQuestionUsage"("questionId", "usedAt");

-- CreateIndex
CREATE INDEX "WorksheetQuestionUsage_teacherId_idx" ON "WorksheetQuestionUsage"("teacherId");

-- AddForeignKey
ALTER TABLE "WorksheetQuestionUsage" ADD CONSTRAINT "WorksheetQuestionUsage_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
