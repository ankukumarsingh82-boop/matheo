-- Working Memory Phase 1: one global current-state blob per student

CREATE TABLE "student_working_memory" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "state_json" JSONB NOT NULL,
  "source_submission_id" TEXT,
  "version" TEXT NOT NULL DEFAULT 'working-memory@1',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "student_working_memory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_working_memory_user_id_key"
  ON "student_working_memory"("user_id");

ALTER TABLE "student_working_memory"
  ADD CONSTRAINT "student_working_memory_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
