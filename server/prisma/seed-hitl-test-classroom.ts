import bcrypt from 'bcrypt';
import {
  ClassEnrollmentStatus,
  GradeLevel,
  UserRole,
  PrismaClient,
} from '@prisma/client';

/**
 * HITL Pilot review E2E fixtures:
 * - testteacher@gmail.com  → visible in /admin/review
 * - teststudent@gmail.com → enrolled student for submit flow
 * - teacherignore@vedora.local → denylist control (must NOT appear in review)
 *
 * Password for all: password1234
 */
const prisma = new PrismaClient();
const PASSWORD = 'password1234';

const TEACHER = {
  id: 'hitl-test-teacher',
  email: 'testteacher@gmail.com',
  name: 'HITL Test Teacher',
};

const STUDENT = {
  id: 'hitl-test-student',
  email: 'teststudent@gmail.com',
  name: 'HITL Test Student',
};

const IGNORE_TEACHER = {
  id: 'hitl-ignore-teacher',
  email: 'teacherignore@vedora.local',
  name: 'HITL Ignore Teacher',
};

const CLASS_ID = 'hitl-test-class-10';
const JOIN_CODE = 'HITL10';
const IGNORE_CLASS_ID = 'hitl-ignore-class';

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== '1') {
    console.error('Refusing to seed in production. Set ALLOW_PROD_SEED=1 to override.');
    process.exit(1);
  }

  console.log('Seeding HITL test classroom...');
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const examDate = new Date('2027-05-10T00:00:00.000Z');

  await prisma.user.upsert({
    where: { email: TEACHER.email },
    update: {
      id: TEACHER.id,
      name: TEACHER.name,
      passwordHash,
      role: UserRole.TEACHER,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId: null,
      emailVerifiedAt: new Date(),
      examDate: new Date('2031-03-31T00:00:00.000Z'),
      targetGrade: 10,
    },
    create: {
      id: TEACHER.id,
      email: TEACHER.email,
      name: TEACHER.name,
      passwordHash,
      role: UserRole.TEACHER,
      emailVerifiedAt: new Date(),
      examDate: new Date('2031-03-31T00:00:00.000Z'),
      targetGrade: 10,
    },
  });

  await prisma.user.upsert({
    where: { email: STUDENT.email },
    update: {
      id: STUDENT.id,
      name: STUDENT.name,
      passwordHash,
      role: UserRole.STUDENT,
      gradeLevel: GradeLevel.CLASS_10,
      studyGoal: 'BOARD',
      emailVerifiedAt: new Date(),
      examDate,
      targetGrade: 1,
    },
    create: {
      id: STUDENT.id,
      email: STUDENT.email,
      name: STUDENT.name,
      passwordHash,
      role: UserRole.STUDENT,
      gradeLevel: GradeLevel.CLASS_10,
      studyGoal: 'BOARD',
      emailVerifiedAt: new Date(),
      examDate,
      targetGrade: 1,
    },
  });

  await prisma.user.upsert({
    where: { email: IGNORE_TEACHER.email },
    update: {
      id: IGNORE_TEACHER.id,
      name: IGNORE_TEACHER.name,
      passwordHash,
      role: UserRole.TEACHER,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId: null,
      emailVerifiedAt: new Date(),
      examDate: new Date('2031-03-31T00:00:00.000Z'),
      targetGrade: 10,
    },
    create: {
      id: IGNORE_TEACHER.id,
      email: IGNORE_TEACHER.email,
      name: IGNORE_TEACHER.name,
      passwordHash,
      role: UserRole.TEACHER,
      emailVerifiedAt: new Date(),
      examDate: new Date('2031-03-31T00:00:00.000Z'),
      targetGrade: 10,
    },
  });

  const classRoom = await prisma.teacherClass.upsert({
    where: { id: CLASS_ID },
    update: {
      teacherId: TEACHER.id,
      name: 'HITL Test Class 10',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_10,
      section: 'HITL',
      joinCode: JOIN_CODE,
      joinCodeEnabled: true,
      joinCodeExpiresAt: null,
    },
    create: {
      id: CLASS_ID,
      teacherId: TEACHER.id,
      name: 'HITL Test Class 10',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_10,
      section: 'HITL',
      joinCode: JOIN_CODE,
      joinCodeEnabled: true,
    },
  });

  await prisma.classEnrollment.upsert({
    where: {
      classId_studentId: {
        classId: classRoom.id,
        studentId: STUDENT.id,
      },
    },
    update: {
      status: ClassEnrollmentStatus.ACTIVE,
      archivedAt: null,
    },
    create: {
      classId: classRoom.id,
      studentId: STUDENT.id,
      status: ClassEnrollmentStatus.ACTIVE,
    },
  });

  await prisma.teacherClass.upsert({
    where: { id: IGNORE_CLASS_ID },
    update: {
      teacherId: IGNORE_TEACHER.id,
      name: 'Ignored Local Class',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_10,
      section: 'X',
      joinCode: 'IGNR10',
      joinCodeEnabled: true,
      joinCodeExpiresAt: null,
    },
    create: {
      id: IGNORE_CLASS_ID,
      teacherId: IGNORE_TEACHER.id,
      name: 'Ignored Local Class',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_10,
      section: 'X',
      joinCode: 'IGNR10',
      joinCodeEnabled: true,
    },
  });

  console.log('HITL test classroom ready.');
  console.log(`Teacher (visible):  ${TEACHER.email} / ${PASSWORD}`);
  console.log(`Student:            ${STUDENT.email} / ${PASSWORD}`);
  console.log(`Teacher (ignored):  ${IGNORE_TEACHER.email} / ${PASSWORD}`);
  console.log(`Class:              ${classRoom.name} (${classRoom.id})`);
  console.log(`Join code:          ${JOIN_CODE}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
