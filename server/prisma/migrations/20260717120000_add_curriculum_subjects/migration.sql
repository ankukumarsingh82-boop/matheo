CREATE TABLE "Subject" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "color" TEXT NOT NULL DEFAULT '#2563eb',
  "order" INTEGER NOT NULL DEFAULT 0,
  "isVisible" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Subject_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Subject_slug_key" ON "Subject"("slug");
CREATE INDEX "Subject_isVisible_order_idx" ON "Subject"("isVisible", "order");

INSERT INTO "Subject" ("id", "slug", "name", "description", "color", "order") VALUES
  ('10000000-0000-4000-8000-000000000001', 'mathematics', 'Mathematics', 'NCERT mathematics lessons and practice.', '#2563eb', 1),
  ('10000000-0000-4000-8000-000000000002', 'physics', 'Physics', 'Physics lessons and practice.', '#7c3aed', 2),
  ('10000000-0000-4000-8000-000000000003', 'chemistry', 'Chemistry', 'Chemistry lessons and practice.', '#059669', 3);

ALTER TABLE "ConceptLesson" ADD COLUMN "subjectId" TEXT;
UPDATE "ConceptLesson"
SET "subjectId" = '10000000-0000-4000-8000-000000000001'
WHERE "subjectId" IS NULL;
ALTER TABLE "ConceptLesson" ALTER COLUMN "subjectId" SET NOT NULL;

CREATE INDEX "ConceptLesson_subjectId_ncertClass_chapterNumber_idx"
  ON "ConceptLesson"("subjectId", "ncertClass", "chapterNumber");

ALTER TABLE "ConceptLesson"
  ADD CONSTRAINT "ConceptLesson_subjectId_fkey"
  FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
