ALTER TYPE "ErrorCode" RENAME TO "ErrorCode_old";

CREATE TYPE "ErrorCode" AS ENUM (
  'SIGN',
  'ALG',
  'CON',
  'FORMULA',
  'GRAPH',
  'UNIT',
  'CALC',
  'LOGIC',
  'TIME',
  'OTHER'
);

ALTER TABLE "Attempt"
ALTER COLUMN "errorCodes" DROP DEFAULT;

ALTER TABLE "Attempt"
ALTER COLUMN "errorCodes" TYPE "ErrorCode"[]
USING ("errorCodes"::text[]::"ErrorCode"[]);

ALTER TABLE "Attempt"
ALTER COLUMN "errorCodes" SET DEFAULT ARRAY[]::"ErrorCode"[];

ALTER TABLE "Problem"
ALTER COLUMN "commonErrorCodes" DROP DEFAULT;

ALTER TABLE "Problem"
ALTER COLUMN "commonErrorCodes" TYPE "ErrorCode"[]
USING ("commonErrorCodes"::text[]::"ErrorCode"[]);

ALTER TABLE "Problem"
ALTER COLUMN "commonErrorCodes" SET DEFAULT ARRAY[]::"ErrorCode"[];

ALTER TABLE "ErrorPatternProfile"
ALTER COLUMN "errorCode" TYPE "ErrorCode"
USING ("errorCode"::text::"ErrorCode");

ALTER TABLE "RecommendationLog"
ALTER COLUMN "targetErrorCode" TYPE "ErrorCode"
USING ("targetErrorCode"::text::"ErrorCode");

ALTER TABLE "WrongNote"
ADD COLUMN IF NOT EXISTS "errorCodes" "ErrorCode"[] NOT NULL DEFAULT ARRAY[]::"ErrorCode"[];

UPDATE "WrongNote"
SET "errorCodes" = CASE "errorType"
  WHEN 'CONCEPT_MISUNDERSTANDING' THEN ARRAY['CON']::"ErrorCode"[]
  WHEN 'CALCULATION_MISTAKE' THEN ARRAY['CALC']::"ErrorCode"[]
  WHEN 'TIME_SHORTAGE' THEN ARRAY['TIME']::"ErrorCode"[]
  ELSE ARRAY['OTHER']::"ErrorCode"[]
END
WHERE coalesce(array_length("errorCodes", 1), 0) = 0;

UPDATE "Attempt"
SET "errorCodes" = CASE
  WHEN "durationSec" > 240 THEN ARRAY['TIME']::"ErrorCode"[]
  ELSE ARRAY['OTHER']::"ErrorCode"[]
END
WHERE "isCorrect" = false
  AND coalesce(array_length("errorCodes", 1), 0) = 0;

DROP TYPE "ErrorCode_old";
