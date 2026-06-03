ALTER TABLE "Tenant"
ADD COLUMN "joinToken" TEXT;

UPDATE "Tenant"
SET "joinToken" = UPPER(
  SUBSTRING(
    MD5("id" || ':' || COALESCE("code", '') || ':' || COALESCE("createdAt"::text, '') || ':' || clock_timestamp()::text),
    1,
    24
  )
)
WHERE "joinToken" IS NULL;

ALTER TABLE "Tenant"
ALTER COLUMN "joinToken" SET NOT NULL;

CREATE UNIQUE INDEX "Tenant_joinToken_key" ON "Tenant"("joinToken");
