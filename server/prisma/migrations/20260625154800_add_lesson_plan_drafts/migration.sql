CREATE TABLE "LessonPlanDraft" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "classId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "gradeLevel" "GradeLevel",
    "durationMin" INTEGER NOT NULL DEFAULT 45,
    "status" "LessonPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "teachingGoal" TEXT,
    "homeworkNote" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LessonPlanDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LessonPlanBlock" (
    "id" TEXT NOT NULL,
    "lessonPlanDraftId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "LessonPlanBlockKind" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "durationMin" INTEGER,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LessonPlanBlock_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LessonPlanDraft_classId_status_updatedAt_idx" ON "LessonPlanDraft"("classId", "status", "updatedAt");
CREATE INDEX "LessonPlanDraft_teacherId_updatedAt_idx" ON "LessonPlanDraft"("teacherId", "updatedAt");
CREATE UNIQUE INDEX "LessonPlanBlock_lessonPlanDraftId_position_key" ON "LessonPlanBlock"("lessonPlanDraftId", "position");
CREATE INDEX "LessonPlanBlock_lessonPlanDraftId_position_idx" ON "LessonPlanBlock"("lessonPlanDraftId", "position");

ALTER TABLE "LessonPlanDraft" ADD CONSTRAINT "LessonPlanDraft_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LessonPlanDraft" ADD CONSTRAINT "LessonPlanDraft_classId_fkey" FOREIGN KEY ("classId") REFERENCES "TeacherClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LessonPlanDraft" ADD CONSTRAINT "LessonPlanDraft_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LessonPlanBlock" ADD CONSTRAINT "LessonPlanBlock_lessonPlanDraftId_fkey" FOREIGN KEY ("lessonPlanDraftId") REFERENCES "LessonPlanDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;
