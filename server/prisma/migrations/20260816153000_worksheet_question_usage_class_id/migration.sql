-- AlterTable
ALTER TABLE "WorksheetQuestionUsage" ADD COLUMN "classId" TEXT;

-- CreateIndex
CREATE INDEX "WorksheetQuestionUsage_classId_questionId_idx" ON "WorksheetQuestionUsage"("classId", "questionId");

-- AddForeignKey
ALTER TABLE "WorksheetQuestionUsage" ADD CONSTRAINT "WorksheetQuestionUsage_classId_fkey" FOREIGN KEY ("classId") REFERENCES "TeacherClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
