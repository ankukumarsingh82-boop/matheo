CREATE TYPE "OfflineMathHelperRequestType" AS ENUM ('SOLVE', 'OCR_SOLVE');
CREATE TYPE "OfflineMathHelperRequestStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED');

CREATE TABLE "OfflineMathHelperRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestType" "OfflineMathHelperRequestType" NOT NULL,
    "status" "OfflineMathHelperRequestStatus" NOT NULL DEFAULT 'QUEUED',
    "requestJson" JSONB NOT NULL,
    "uploadFiles" JSONB,
    "resultJson" JSONB,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "viewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfflineMathHelperRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OfflineMathHelperRequest_userId_createdAt_idx" ON "OfflineMathHelperRequest"("userId", "createdAt");
CREATE INDEX "OfflineMathHelperRequest_userId_status_createdAt_idx" ON "OfflineMathHelperRequest"("userId", "status", "createdAt");

ALTER TABLE "OfflineMathHelperRequest" ADD CONSTRAINT "OfflineMathHelperRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
