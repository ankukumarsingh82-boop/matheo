CREATE TABLE "CustomQuestionPaper" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Custom Question Paper',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomQuestionPaper_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomQuestionPaperItem" (
    "id" TEXT NOT NULL,
    "paperId" TEXT NOT NULL,
    "sourceQuestionId" TEXT,
    "source" TEXT,
    "sourceAssessment" TEXT,
    "sourceType" TEXT,
    "classLevel" INTEGER,
    "chapterCode" TEXT,
    "topicCode" TEXT,
    "questionType" TEXT,
    "difficultyTag" TEXT,
    "difficultyLevel" INTEGER,
    "estimatedTimeSec" INTEGER NOT NULL DEFAULT 120,
    "body" TEXT NOT NULL,
    "answer" TEXT,
    "options" JSONB,
    "hints" JSONB,
    "conceptCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "solution" JSONB,
    "questionJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomQuestionPaperItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomQuestionPaper_userId_title_key" ON "CustomQuestionPaper"("userId", "title");
CREATE INDEX "CustomQuestionPaper_userId_updatedAt_idx" ON "CustomQuestionPaper"("userId", "updatedAt");
CREATE UNIQUE INDEX "CustomQuestionPaperItem_paperId_sourceQuestionId_key" ON "CustomQuestionPaperItem"("paperId", "sourceQuestionId");
CREATE INDEX "CustomQuestionPaperItem_paperId_createdAt_idx" ON "CustomQuestionPaperItem"("paperId", "createdAt");

ALTER TABLE "CustomQuestionPaper" ADD CONSTRAINT "CustomQuestionPaper_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomQuestionPaperItem" ADD CONSTRAINT "CustomQuestionPaperItem_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "CustomQuestionPaper"("id") ON DELETE CASCADE ON UPDATE CASCADE;
