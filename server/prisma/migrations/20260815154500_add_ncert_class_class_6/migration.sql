-- Prisma schema already includes NcertClass.CLASS_6 (ConceptLesson / curriculum).
-- GradeLevel.CLASS_6 was added in 20260805143000; the NcertClass enum was missed.
ALTER TYPE "NcertClass" ADD VALUE 'CLASS_6' BEFORE 'CLASS_7';
