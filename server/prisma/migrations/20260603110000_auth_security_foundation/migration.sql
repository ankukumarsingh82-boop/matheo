ALTER TABLE "User"
ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMPTZ;

UPDATE "User"
SET "emailVerifiedAt" = COALESCE("emailVerifiedAt", "createdAt")
WHERE "emailVerifiedAt" IS NULL;

CREATE TABLE IF NOT EXISTS "AuthAuditLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "email" TEXT,
  "eventType" TEXT NOT NULL,
  "success" BOOLEAN NOT NULL,
  "failureReason" TEXT,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthAuditLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuthAuditLog_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AuthAuditLog_userId_createdAt_idx"
ON "AuthAuditLog" ("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "AuthAuditLog_email_createdAt_idx"
ON "AuthAuditLog" ("email", "createdAt");

CREATE INDEX IF NOT EXISTS "AuthAuditLog_eventType_createdAt_idx"
ON "AuthAuditLog" ("eventType", "createdAt");

CREATE INDEX IF NOT EXISTS "AuthAuditLog_ipAddress_createdAt_idx"
ON "AuthAuditLog" ("ipAddress", "createdAt");
