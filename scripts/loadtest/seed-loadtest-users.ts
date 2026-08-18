/**
 * Seed 2 teachers + N students + TeacherClasses for Azure/API load tests.
 *
 * - Teacher 1 owns loadtest-class-50 (primary mixed load class).
 * - Teacher 2 owns loadtest-class-teacher2 (light browse only; no co-teacher model).
 *
 * Safety: refuses to run unless ALLOW_AZURE_LOADTEST_SEED=1.
 *
 * Usage (from repo root, with Azure or local DATABASE_URL):
 *   ALLOW_AZURE_LOADTEST_SEED=1 DATABASE_URL='...' npm -w server exec -- ts-node ../scripts/loadtest/seed-loadtest-users.ts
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

function loadtestDir() {
  const cwd = process.cwd();
  if (cwd.endsWith('/server') || cwd.endsWith('\\server')) {
    return join(cwd, '..', 'scripts', 'loadtest');
  }
  return join(cwd, 'scripts', 'loadtest');
}

const STUDENT_COUNT = Number(process.env.LOADTEST_STUDENT_COUNT ?? 50);
const PASSWORD = process.env.LOADTEST_PASSWORD ?? 'LoadTestPass1234';
const TENANT_ID = 'loadtest-tenant-vedora';
const TEACHER_ID = 'loadtest-teacher-main';
const TEACHER2_ID = 'loadtest-teacher-2';
const TEACHER_EMAIL = process.env.LOADTEST_TEACHER_EMAIL ?? 'loadtest.teacher@vedora.load';
const TEACHER2_EMAIL = process.env.LOADTEST_TEACHER2_EMAIL ?? 'loadtest.teacher2@vedora.load';
const CLASS_ID = 'loadtest-class-50';
const CLASS2_ID = 'loadtest-class-teacher2';
const JOIN_CODE = process.env.LOADTEST_JOIN_CODE ?? 'LOAD-50';
const JOIN_CODE_2 = process.env.LOADTEST_JOIN_CODE_2 ?? 'LOAD-T2';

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

async function ensureTeacherAccount(opts: {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
}) {
  const user = await prisma.user.upsert({
    where: { email: opts.email },
    update: {
      name: opts.name,
      passwordHash: opts.passwordHash,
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
      id: opts.id,
      email: opts.email,
      passwordHash: opts.passwordHash,
      name: opts.name,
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

async function ensureClass(opts: {
  id: string;
  teacherId: string;
  name: string;
  joinCode: string;
  description: string;
  currentTopic: string;
}) {
  await prisma.teacherClass.upsert({
    where: { id: opts.id },
    update: {
      tenantId: TENANT_ID,
      teacherId: opts.teacherId,
      name: opts.name,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      section: 'LT',
      currentChapter: 'Load Test',
      currentTopic: opts.currentTopic,
      syllabusProgress: 0,
      description: opts.description,
      joinCode: opts.joinCode,
      joinCodeEnabled: true,
      joinCodeExpiresAt: null,
      archivedAt: null,
    },
    create: {
      id: opts.id,
      tenantId: TENANT_ID,
      teacherId: opts.teacherId,
      name: opts.name,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      section: 'LT',
      currentChapter: 'Load Test',
      currentTopic: opts.currentTopic,
      syllabusProgress: 0,
      description: opts.description,
      joinCode: opts.joinCode,
      joinCodeEnabled: true,
    },
  });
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
  const teacher = await ensureTeacherAccount({
    id: TEACHER_ID,
    email: TEACHER_EMAIL,
    name: 'Load Test Teacher',
    passwordHash,
  });
  const teacher2 = await ensureTeacherAccount({
    id: TEACHER2_ID,
    email: TEACHER2_EMAIL,
    name: 'Load Test Teacher 2',
    passwordHash,
  });

  const students = [];
  for (let i = 0; i < STUDENT_COUNT; i += 1) {
    students.push(await ensureStudent(i, passwordHash));
  }

  await ensureClass({
    id: CLASS_ID,
    teacherId: teacher.id,
    name: 'Load Test Class 50',
    joinCode: JOIN_CODE,
    description: 'Primary synthetic class for hybrid API + browser load testing.',
    currentTopic: 'Concurrent mixed load',
  });

  await ensureClass({
    id: CLASS2_ID,
    teacherId: teacher2.id,
    name: 'Load Test Class Teacher2',
    joinCode: JOIN_CODE_2,
    description: 'Secondary class for teacher-2 light browse VUs (no co-teacher on class-50).',
    currentTopic: 'Teacher light browse',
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
    teacher2Email: TEACHER2_EMAIL,
    password: PASSWORD,
    classId: CLASS_ID,
    class2Id: CLASS2_ID,
    joinCode: JOIN_CODE,
    joinCode2: JOIN_CODE_2,
    studentCount: STUDENT_COUNT,
    studentEmails: students.map((s) => s.email),
    notes: [
      'Teacher 1 owns loadtest-class-50 (primary). Teacher 2 owns loadtest-class-teacher2 (light only).',
      'Publish an assignment in class-50, then set ASSIGNMENT_ID for k6 / browser cohort.',
      'Auth login is rate-limited (5/min/IP) — use prefetch-tokens.cjs before k6.',
      'p150: LOADTEST_STUDENT_COUNT=155; k6 uses 01–150; humans 151–152; browsers 153–155.',
      'Replace fixtures/solution-a.pdf and solution-b.pdf with your real PDFs.',
    ],
  };

  // Always write next to this script (works whether cwd is repo root or server/).
  const outPath = join(loadtestDir(), 'seed-manifest.json');
  writeFileSync(outPath, JSON.stringify(manifest, null, 2));

  console.log('\nLoad-test seed complete.');
  console.log(`Teacher:  ${TEACHER_EMAIL}`);
  console.log(`Teacher2: ${TEACHER2_EMAIL}`);
  console.log(`Password: ${PASSWORD}`);
  console.log(`Class ID:  ${CLASS_ID}`);
  console.log(`Class2 ID: ${CLASS2_ID}`);
  console.log(`Join codes: ${JOIN_CODE} / ${JOIN_CODE_2}`);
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
