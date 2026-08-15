import bcrypt from 'bcrypt';
import {
  AssignmentSubmissionStatus,
  ClassEnrollmentStatus,
  ErrorCode,
  ErrorType,
  GradeLevel,
  MasteryTrend,
  MasteryUpdateSource,
  NoteStatus,
  Prisma,
  SessionContext,
  UserRole,
} from '@prisma/client';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const DEV_STUDENT_ID = 'dev-student-monitor';
const DEV_EMAIL = 'dev.student@vedora.local';
const DEV_PASSWORD = 'password1234';
const DEV_NAME = 'Dev Student';
const TENANT_ID = 'demo-tenant-vedora';
const UNIT_ID = 'demo-unit-class-12-mathematics';

const ENROLLED_CLASS_CODES = ['VED-12RF', 'VED-12MT', 'VED-12IG', 'VED-12PB', 'VED-12VA'] as const;

function recentDate(daysAgo: number, hour = 10) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, 0, 0, 0);
  return date;
}

function isoWeek(date = new Date()) {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function classSeedIdFromJoinCode(joinCode: string) {
  const map: Record<string, string> = {
    'VED-12RF': 'relations-functions',
    'VED-12MT': 'matrices',
    'VED-12IG': 'integrals',
    'VED-12PB': 'probability',
    'VED-12VA': 'vector-algebra',
  };
  return map[joinCode];
}

function submissionId(assignmentId: string, studentId: string) {
  return `dev-submission-${assignmentId}-${studentId}`;
}

function attemptId(studentId: string, classSeedId: string, index: number) {
  return `dev-attempt-${studentId}-${classSeedId}-${index + 1}`;
}

async function clearDevStudentData(userId: string) {
  await prisma.$transaction([
    prisma.studentAnswerCopy.deleteMany({ where: { uploadedById: userId } }),
    prisma.assignmentSubmission.deleteMany({ where: { studentId: userId } }),
    prisma.classEnrollment.deleteMany({ where: { studentId: userId } }),
    prisma.errorPatternProfile.deleteMany({ where: { userId } }),
    prisma.masteryTrajectory.deleteMany({ where: { userId } }),
    prisma.attempt.deleteMany({ where: { userId } }),
    prisma.wrongNote.deleteMany({ where: { userId } }),
    prisma.dailyActivity.deleteMany({ where: { userId } }),
    prisma.masterySnapshot.deleteMany({ where: { userId } }),
    prisma.mockExamResult.deleteMany({ where: { userId } }),
    prisma.weeklyReport.deleteMany({ where: { userId } }),
    prisma.conceptProgress.deleteMany({ where: { userId } }),
  ]);
}

async function ensureDevStudent(passwordHash: string) {
  const user = await prisma.user.upsert({
    where: { email: DEV_EMAIL },
    update: {
      id: DEV_STUDENT_ID,
      name: DEV_NAME,
      passwordHash,
      role: UserRole.STUDENT,
      gradeLevel: GradeLevel.CLASS_12,
      schoolLevel: 'HIGH',
      studyGoal: 'BOARD',
      tenantId: TENANT_ID,
      emailVerifiedAt: new Date(),
      examDate: new Date('2027-03-15T00:00:00.000Z'),
      targetGrade: 12,
      country: 'IN',
      deletedAt: null,
    },
    create: {
      id: DEV_STUDENT_ID,
      email: DEV_EMAIL,
      passwordHash,
      name: DEV_NAME,
      role: UserRole.STUDENT,
      gradeLevel: GradeLevel.CLASS_12,
      schoolLevel: 'HIGH',
      studyGoal: 'BOARD',
      tenantId: TENANT_ID,
      emailVerifiedAt: new Date(),
      examDate: new Date('2027-03-15T00:00:00.000Z'),
      targetGrade: 12,
      country: 'IN',
    },
  });

  await prisma.onboardingSession.upsert({
    where: { userId: user.id },
    update: {
      entryPoint: 'email',
      currentStep: 'done',
      screensViewed: ['account', 'role', 'grade', 'done'],
      draft: { name: DEV_NAME, role: UserRole.STUDENT, gradeLevel: GradeLevel.CLASS_12 },
      completedAt: new Date(),
    },
    create: {
      userId: user.id,
      entryPoint: 'email',
      currentStep: 'done',
      screensViewed: ['account', 'role', 'grade', 'done'],
      draft: { name: DEV_NAME, role: UserRole.STUDENT, gradeLevel: GradeLevel.CLASS_12 },
      completedAt: new Date(),
    },
  });

  return user;
}

async function seedClassEnrollmentsAndSubmissions(userId: string) {
  const classes = await prisma.teacherClass.findMany({
    where: { joinCode: { in: [...ENROLLED_CLASS_CODES] } },
    include: {
      assignments: {
        where: { status: { in: ['PUBLISHED', 'CLOSED'] } },
        orderBy: { publishedAt: 'asc' },
      },
    },
  });

  if (classes.length !== ENROLLED_CLASS_CODES.length) {
    const found = new Set(classes.map((row) => row.joinCode));
    const missing = ENROLLED_CLASS_CODES.filter((code) => !found.has(code));
    throw new Error(
      `Teacher demo classes missing (${missing.join(', ')}). Run: npm -w server run db:seed-teacher-demo`,
    );
  }

  const enrollmentRows: Prisma.ClassEnrollmentCreateManyInput[] = classes.map((classRoom, index) => ({
    id: `dev-enrollment-${userId}-${classRoom.id}`,
    classId: classRoom.id,
    studentId: userId,
    status: ClassEnrollmentStatus.ACTIVE,
    joinedAt: recentDate(20 - index * 3, 9),
  }));

  const submissionRows: Prisma.AssignmentSubmissionCreateManyInput[] = [];
  for (const classRoom of classes) {
    classRoom.assignments.forEach((assignment, assignmentIndex) => {
      const statusCycle = [
        AssignmentSubmissionStatus.GRADED,
        AssignmentSubmissionStatus.SUBMITTED,
        AssignmentSubmissionStatus.NOT_STARTED,
      ];
      const status = statusCycle[(assignmentIndex + classes.indexOf(classRoom)) % statusCycle.length];
      const maxMarks = assignment.totalMarks ?? 20;
      const marksScored = status === AssignmentSubmissionStatus.NOT_STARTED
        ? null
        : Math.max(8, maxMarks - assignmentIndex * 2);

      submissionRows.push({
        id: submissionId(assignment.id, userId),
        assignmentId: assignment.id,
        studentId: userId,
        status,
        answerText: status === AssignmentSubmissionStatus.NOT_STARTED
          ? null
          : `${DEV_NAME} working for ${assignment.title}.`,
        marksScored,
        maxMarks,
        teacherNote: status === AssignmentSubmissionStatus.NOT_STARTED
          ? null
          : 'Good structure — tighten theorem statements on the next attempt.',
        submittedAt: status === AssignmentSubmissionStatus.NOT_STARTED ? null : recentDate(assignmentIndex + 1, 15),
        gradedAt: status === AssignmentSubmissionStatus.GRADED ? recentDate(assignmentIndex, 18) : null,
      });
    });
  }

  await prisma.classEnrollment.createMany({ data: enrollmentRows, skipDuplicates: true });
  if (submissionRows.length > 0) {
    await prisma.assignmentSubmission.createMany({ data: submissionRows, skipDuplicates: true });
  }

  return classes;
}

async function seedConceptProgress(userId: string) {
  const lessons = await prisma.conceptLesson.findMany({
    where: { ncertClass: 'CLASS_12' },
    orderBy: { chapterCode: 'asc' },
    take: 5,
  });

  if (!lessons.length) {
    throw new Error('No concept lessons found. Run: npm run db:seed');
  }

  const progressRows: Prisma.ConceptProgressCreateManyInput[] = lessons.map((lesson, index) => ({
    id: `dev-concept-progress-${userId}-${lesson.id}`,
    userId,
    lessonId: lesson.id,
    currentStep: index < 2 ? 5 : index === 2 ? 3 : 1,
    completedSteps: index < 2 ? [1, 2, 3, 4, 5] : index === 2 ? [1, 2] : [],
    masteredAt: index < 2 ? recentDate(4 + index, 11) : null,
    retrievalScore: index < 2 ? 78 + index * 4 : index === 2 ? 62 : null,
    durationSec: 900 + index * 240,
    startedAt: recentDate(10 + index, 10),
    updatedAt: recentDate(index, 16),
  }));

  await prisma.conceptProgress.createMany({ data: progressRows, skipDuplicates: true });
}

async function seedDailyActivity(userId: string) {
  const rows: Prisma.DailyActivityCreateManyInput[] = Array.from({ length: 9 }, (_, index) => {
    const daysAgo = index;
    return {
      id: `dev-activity-${userId}-${daysAgo}`,
      userId,
      date: recentDate(daysAgo, 12),
      durationMin: 18 + (index % 4) * 7,
      problemsSolved: 4 + (index % 5),
      accuracyPct: 62 + (index % 6) * 5,
      intensity: Math.min(3, 1 + (index % 3)),
    };
  });

  await prisma.dailyActivity.createMany({ data: rows, skipDuplicates: true });
}

async function seedMasteryAndAttempts(userId: string, classes: Array<{ id: string; joinCode: string | null }>) {
  const concepts = await prisma.concept.findMany({
    where: { unitId: UNIT_ID },
    take: 8,
  });

  const masteryRows: Prisma.MasteryTrajectoryCreateManyInput[] = concepts.map((concept, index) => {
    const masteryScore = 38 + (index * 7) % 48;
    return {
      id: `dev-mastery-${userId}-${concept.id}`,
      userId,
      conceptId: concept.id,
      tenantId: TENANT_ID,
      masteryScore,
      confidenceInterval: 4.5,
      trend: masteryScore < 45 ? MasteryTrend.DOWN : masteryScore < 65 ? MasteryTrend.STABLE : MasteryTrend.UP,
      evidenceCount: 4 + (index % 3),
      recentAccuracy: Number(((masteryScore / 100) * 0.9).toFixed(2)),
      averageResponseTimeSec: 130 + index * 12,
      hintUsageRate: 0.2,
      confidenceGap: masteryScore < 50 ? -0.1 : 0.04,
      lastAttemptAt: recentDate(index % 4, 14),
      updatedBy: MasteryUpdateSource.HYBRID,
    };
  });

  const attemptRows: Prisma.AttemptCreateManyInput[] = [];
  for (const classRoom of classes) {
    const classSeedId = classSeedIdFromJoinCode(classRoom.joinCode ?? '');
    if (!classSeedId) continue;

    const problemIds = [
      `demo-problem-${classSeedId}-1`,
      `demo-problem-${classSeedId}-2`,
    ];

    problemIds.forEach((problemId, attemptIndex) => {
      const incorrect = attemptIndex % 2 === 0;
      attemptRows.push({
        id: attemptId(userId, classSeedId, attemptIndex),
        userId,
        problemId,
        tenantId: TENANT_ID,
        context: SessionContext.PRACTICE,
        answer: incorrect ? 'Needs revision' : 'Correct solution',
        isCorrect: !incorrect,
        durationSec: 140 + attemptIndex * 28,
        responseTimeMs: 130000 + attemptIndex * 15000,
        confidence: 60 + attemptIndex * 8,
        selfConfidenceScore: 2 + attemptIndex,
        hintUsed: incorrect,
        hintCount: incorrect ? 1 : 0,
        errorCodes: incorrect ? [ErrorCode.CALC, ErrorCode.NOTATION] : [],
        deviceType: 'web',
        createdAt: recentDate(attemptIndex + 2, 16),
      });
    });
  }

  await prisma.masteryTrajectory.createMany({ data: masteryRows, skipDuplicates: true });
  if (attemptRows.length > 0) {
    await prisma.attempt.createMany({ data: attemptRows, skipDuplicates: true });
  }

  await prisma.masterySnapshot.createMany({
    data: [
      {
        id: `dev-mastery-snapshot-${userId}-${UNIT_ID}`,
        userId,
        unitId: UNIT_ID,
        score: 58,
        samples: 16,
        studyTimeMin: 124,
        lastErrorTypes: { CALCULATION_MISTAKE: 2, CONCEPT_MISUNDERSTANDING: 1 },
        lastAttemptAt: recentDate(1, 17),
      },
    ],
    skipDuplicates: true,
  });
}

async function seedWrongNotes(userId: string) {
  const problems = await prisma.problem.findMany({
    where: { id: { startsWith: 'demo-problem-' } },
    take: 3,
  });

  if (!problems.length) return;

  const rows: Prisma.WrongNoteCreateManyInput[] = problems.map((problem, index) => ({
    id: `dev-wrong-note-${userId}-${problem.id}`,
    userId,
    problemId: problem.id,
    errorType: [ErrorType.CONCEPT_MISUNDERSTANDING, ErrorType.CALCULATION_MISTAKE, ErrorType.OTHER][index % 3],
    errorCodes: [[ErrorCode.CALC], [ErrorCode.NOTATION], [ErrorCode.MISSING_THEOREM]][index % 3],
    insight: `Review ${slug(problem.id)} — focus on notation and theorem statements.`,
    status: index === 2 ? NoteStatus.MASTERED : NoteStatus.PENDING,
    similarCount: index,
    occurrences: 1 + index,
    easinessFactor: 2.4,
    intervalDays: 1 + index,
    repetitionCount: index,
    nextReviewAt: recentDate(-(index + 1), 8),
    createdAt: recentDate(6 - index, 13),
    updatedAt: recentDate(index, 15),
  }));

  await prisma.wrongNote.createMany({ data: rows, skipDuplicates: true });
}

async function seedMockResults(userId: string) {
  const mockExams = await prisma.mockExam.findMany({
    orderBy: { createdAt: 'asc' },
    take: 2,
  });

  if (!mockExams.length) return;

  const rows: Prisma.MockExamResultCreateManyInput[] = mockExams.map((mockExam, index) => ({
    id: `dev-mock-result-${userId}-${mockExam.id}`,
    userId,
    mockExamId: mockExam.id,
    score: 58 + index * 11,
    grade: 6 - index,
    percentile: 42 + index * 14,
    durationMin: 42 + index * 8,
    takenAt: recentDate(8 - index * 3, 10),
  }));

  await prisma.mockExamResult.createMany({ data: rows, skipDuplicates: true });
}

async function seedWeeklyReport(userId: string) {
  const now = new Date();
  const weekStart = recentDate(6, 0);
  const weekEnd = recentDate(0, 23);

  await prisma.weeklyReport.create({
    data: {
      id: `dev-weekly-report-${userId}-${isoWeek(now)}`,
      userId,
      isoWeek: isoWeek(now),
      weekStart,
      weekEnd,
      totalHours: 4.5,
      problemsSolved: 28,
      accuracyPct: 71,
      aiScore: 7.4,
      mentorMessage:
        'Strong momentum this week. Keep pushing Probability and Integrals — your class homework is nearly caught up.',
      studentSummary: 'You studied consistently and improved accuracy on board-style drills.',
      parentSummary: 'Steady effort with visible improvement in homework completion.',
      generatedAt: recentDate(0, 20),
    },
  });
}

async function main() {
  console.log('Seeding dedicated dev student monitor account...');
  const passwordHash = await bcrypt.hash(DEV_PASSWORD, 10);
  const user = await ensureDevStudent(passwordHash);

  await clearDevStudentData(user.id);
  const classes = await seedClassEnrollmentsAndSubmissions(user.id);
  await seedConceptProgress(user.id);
  await seedDailyActivity(user.id);
  await seedMasteryAndAttempts(user.id, classes);
  await seedWrongNotes(user.id);
  await seedMockResults(user.id);
  await seedWeeklyReport(user.id);

  console.log('\nDev student ready:');
  console.log(`  Email:    ${DEV_EMAIL}`);
  console.log(`  Password: ${DEV_PASSWORD}`);
  console.log(`  Classes:  ${ENROLLED_CLASS_CODES.join(', ')}`);
  console.log('  Progress: concept lessons, streak, mastery, wrong notes, mocks, weekly report');
}

main()
  .catch((error) => {
    console.error('Student dev seed failed');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
