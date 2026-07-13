/**
 * Seed 1 teacher + 50 students + one TeacherClass for Azure/API load tests.
 *
 * Safety: refuses to run unless ALLOW_AZURE_LOADTEST_SEED=1.
 *
 * Usage (from repo root, with Azure or local DATABASE_URL):
 *   ALLOW_AZURE_LOADTEST_SEED=1 DATABASE_URL='...' npm -w server exec -- ts-node ../scripts/loadtest/seed-loadtest-users.ts
 *
 * Or from server/:
 *   ALLOW_AZURE_LOADTEST_SEED=1 npx ts-node ../scripts/loadtest/seed-loadtest-users.ts
 */
import bcrypt from 'bcrypt';
import {
  ClassEnrollmentStatus,
  GradeLevel,
  UserRole,
  PrismaClient,
} from '@prisma/client';
import { writeFileSync } from 'fs';
import { join } from 'path';

const prisma = new PrismaClient();

const STUDENT_COUNT = Number(process.env.LOADTEST_STUDENT_COUNT ?? 50);
const PASSWORD = process.env.LOADTEST_PASSWORD ?? 'LoadTestPass1234';
const TENANT_ID = 'loadtest-tenant-vedora';
const TEACHER_ID = 'loadtest-teacher-main';
const TEACHER_EMAIL = process.env.LOADTEST_TEACHER_EMAIL ?? 'loadtest.teacher@vedora.load';
const CLASS_ID = 'loadtest-class-50';
const JOIN_CODE = process.env.LOADTEST_JOIN_CODE ?? 'LOAD-50';

function studentEmail(index: number) {
  return `loadtest.student.${String(index + 1).padStart(2, '0')}@vedora.load`;
}

function studentId(index: number) {
  return `loadtest-student-${String(index + 1).padStart(2, '0')}`;
}

function studentName(index: number) {
  return `Load Student ${String(index + 1).padStart(2, '0')}`;
}

async function ensureTenant() {
  await prisma.tenant.upsert({
    where: { id: TENANT_ID },
    update: {
      name: 'Vedora Load Test',
      code: 'vedora-loadtest',
      joinToken: 'vedora-loadtest-join',
      contactEmail: 'loadtest@vedora.load',
      status: 'active',
    },
    create: {
      id: TENANT_ID,
      name: 'Vedora Load Test',
      code: 'vedora-loadtest',
      joinToken: 'vedora-loadtest-join',
      contactEmail: 'loadtest@vedora.load',
      status: 'active',
    },
  });
}

async function ensureTeacher(passwordHash: string) {
  const user = await prisma.user.upsert({
    where: { email: TEACHER_EMAIL },
    update: {
      name: 'Load Test Teacher',
      passwordHash,
      role: UserRole.TEACHER,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId: TENANT_ID,
      emailVerifiedAt: new Date(),
      examDate: new Date('2031-03-31T00:00:00.000Z'),
      targetGrade: 12,
      country: 'IN',
      deletedAt: null,
    },
    create: {
      id: TEACHER_ID,
      email: TEACHER_EMAIL,
      passwordHash,
      name: 'Load Test Teacher',
      role: UserRole.TEACHER,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId: TENANT_ID,
      emailVerifiedAt: new Date(),
      examDate: new Date('2031-03-31T00:00:00.000Z'),
      targetGrade: 12,
      country: 'IN',
    },
  });

  await prisma.onboardingSession.upsert({
    where: { userId: user.id },
    update: {
      entryPoint: 'email',
      currentStep: 'done',
      screensViewed: ['account', 'role', 'done'],
      draft: { name: user.name, role: UserRole.TEACHER },
      completedAt: new Date(),
    },
    create: {
      userId: user.id,
      entryPoint: 'email',
      currentStep: 'done',
      screensViewed: ['account', 'role', 'done'],
      draft: { name: user.name, role: UserRole.TEACHER },
      completedAt: new Date(),
    },
  });

  return user;
}

async function ensureStudent(index: number, passwordHash: string) {
  const email = studentEmail(index);
  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name: studentName(index),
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
      id: studentId(index),
      email,
      passwordHash,
      name: studentName(index),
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
      draft: { name: user.name, role: UserRole.STUDENT, gradeLevel: GradeLevel.CLASS_12 },
      completedAt: new Date(),
    },
    create: {
      userId: user.id,
      entryPoint: 'email',
      currentStep: 'done',
      screensViewed: ['account', 'role', 'grade', 'done'],
      draft: { name: user.name, role: UserRole.STUDENT, gradeLevel: GradeLevel.CLASS_12 },
      completedAt: new Date(),
    },
  });

  return user;
}

async function main() {
  if (process.env.ALLOW_AZURE_LOADTEST_SEED !== '1') {
    console.error(
      'Refusing to seed. Set ALLOW_AZURE_LOADTEST_SEED=1 to confirm you intend to write load-test users.',
    );
    process.exitCode = 1;
    return;
  }

  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required.');
    process.exitCode = 1;
    return;
  }

  if (!Number.isFinite(STUDENT_COUNT) || STUDENT_COUNT < 1 || STUDENT_COUNT > 200) {
    console.error('LOADTEST_STUDENT_COUNT must be between 1 and 200.');
    process.exitCode = 1;
    return;
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  await ensureTenant();
  const teacher = await ensureTeacher(passwordHash);

  const students = [];
  for (let i = 0; i < STUDENT_COUNT; i += 1) {
    students.push(await ensureStudent(i, passwordHash));
  }

  await prisma.teacherClass.upsert({
    where: { id: CLASS_ID },
    update: {
      tenantId: TENANT_ID,
      teacherId: teacher.id,
      name: 'Load Test Class 50',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      section: 'LT',
      currentChapter: 'Load Test',
      currentTopic: 'Concurrent submit',
      syllabusProgress: 0,
      description: 'Synthetic class for API load testing (50 students).',
      joinCode: JOIN_CODE,
      joinCodeEnabled: true,
      joinCodeExpiresAt: null,
      archivedAt: null,
    },
    create: {
      id: CLASS_ID,
      tenantId: TENANT_ID,
      teacherId: teacher.id,
      name: 'Load Test Class 50',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      section: 'LT',
      currentChapter: 'Load Test',
      currentTopic: 'Concurrent submit',
      syllabusProgress: 0,
      description: 'Synthetic class for API load testing (50 students).',
      joinCode: JOIN_CODE,
      joinCodeEnabled: true,
    },
  });

  for (const student of students) {
    await prisma.classEnrollment.upsert({
      where: {
        classId_studentId: { classId: CLASS_ID, studentId: student.id },
      },
      update: {
        status: ClassEnrollmentStatus.ACTIVE,
        archivedAt: null,
      },
      create: {
        id: `loadtest-enroll-${student.id}`,
        classId: CLASS_ID,
        studentId: student.id,
        status: ClassEnrollmentStatus.ACTIVE,
      },
    });
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    teacherEmail: TEACHER_EMAIL,
    password: PASSWORD,
    classId: CLASS_ID,
    joinCode: JOIN_CODE,
    studentCount: STUDENT_COUNT,
    studentEmails: students.map((s) => s.email),
    notes: [
      'Publish an assignment in this class, then set ASSIGNMENT_ID for k6.',
      'Auth login is rate-limited (5/min/IP) — use prefetch-tokens.cjs before k6.',
      'Replace fixtures/solution-a.pdf and solution-b.pdf with your real PDFs.',
    ],
  };

  // Resolve from repo root when run via `npm run loadtest:seed` (cwd = monorepo root).
  const outPath = join(process.cwd(), 'scripts/loadtest/seed-manifest.json');
  writeFileSync(outPath, JSON.stringify(manifest, null, 2));

  console.log('\nLoad-test seed complete.');
  console.log(`Teacher: ${TEACHER_EMAIL}`);
  console.log(`Password: ${PASSWORD}`);
  console.log(`Class ID: ${CLASS_ID}`);
  console.log(`Join code: ${JOIN_CODE}`);
  console.log(`Students: ${STUDENT_COUNT} (${studentEmail(0)} … ${studentEmail(STUDENT_COUNT - 1)})`);
  console.log(`Manifest: ${outPath}`);
}

main()
  .catch((error) => {
    console.error('Load-test seed failed');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
