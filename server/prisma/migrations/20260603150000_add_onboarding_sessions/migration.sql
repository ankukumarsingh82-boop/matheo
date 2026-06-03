CREATE TABLE "OnboardingSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entryPoint" TEXT NOT NULL DEFAULT 'email',
    "currentStep" TEXT NOT NULL DEFAULT 'verify',
    "screensViewed" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "draft" JSONB,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OnboardingSession_userId_key" ON "OnboardingSession"("userId");
CREATE INDEX "OnboardingSession_completedAt_updatedAt_idx" ON "OnboardingSession"("completedAt", "updatedAt");

ALTER TABLE "OnboardingSession"
ADD CONSTRAINT "OnboardingSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "OnboardingSession" (
    "id",
    "userId",
    "entryPoint",
    "currentStep",
    "screensViewed",
    "completedAt",
    "createdAt",
    "updatedAt"
)
SELECT
    md5('onboarding:' || "id"),
    "id",
    'legacy',
    'done',
    ARRAY['legacy-import'],
    COALESCE("emailVerifiedAt", "createdAt"),
    "createdAt",
    CURRENT_TIMESTAMP
FROM "User"
WHERE NOT EXISTS (
    SELECT 1
    FROM "OnboardingSession" session
    WHERE session."userId" = "User"."id"
);
