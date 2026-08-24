import bcrypt from 'bcrypt';
import {
  ClassEnrollmentStatus,
  GradeLevel,
  UserRole,
  PrismaClient,
} from '@prisma/client';

/**
 * Corrector Test demo classroom:
 * - One school (tenant) shared by principal + teacher + 35 students
 * - Teacher email is @vedora.demo so it appears in /admin/review
 * - No worksheet/assignment — teacher uploads the question paper in the UI
 *
 * Password for all: password1234
 */
const prisma = new PrismaClient();
const PASSWORD = 'password1234';

const TENANT_ID = 'corrector-test-tenant';
const TENANT_CODE = 'corrector-test';
const JOIN_TOKEN = 'CORRECTORJOIN';

const PRINCIPAL = {
  id: 'corrector-test-principal',
  email: 'principal.corrector@vedora.demo',
  name: 'Corrector Test Principal',
};

const TEACHER = {
  id: 'corrector-test-teacher',
  email: 'teacher.corrector@vedora.demo',
  name: 'Corrector Test Teacher',
};

const CLASS_ID = 'corrector-test-class';
const JOIN_CODE = 'CORTST';
const STUDENT_COUNT = 35;

function studentPad(index: number) {
  return String(index).padStart(2, '0');
}

function studentSpec(index: number) {
  return {
    id: `corrector-test-student-${studentPad(index)}`,
    email: `student${studentPad(index)}.corrector@vedora.demo`,
    name: `Student ${index}`,
  };
}

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== '1') {
    console.error('Refusing to seed in production. Set ALLOW_PROD_SEED=1 to override.');
    process.exit(1);
  }

  console.log('Seeding Corrector Test classroom...');
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const examDate = new Date('2027-05-10T00:00:00.000Z');
  const teacherExamDate = new Date('2031-03-31T00:00:00.000Z');

  const tenant = await prisma.tenant.upsert({
    where: { id: TENANT_ID },
    update: {
      name: 'Corrector Test School',
      code: TENANT_CODE,
      joinToken: JOIN_TOKEN,
      contactEmail: PRINCIPAL.email,
      status: 'active',
    },
    create: {
      id: TENANT_ID,
      name: 'Corrector Test School',
      code: TENANT_CODE,
      joinToken: JOIN_TOKEN,
      contactEmail: PRINCIPAL.email,
      status: 'active',
    },
  });

  await prisma.user.upsert({
    where: { email: PRINCIPAL.email },
    update: {
      name: PRINCIPAL.name,
      passwordHash,
      role: UserRole.PRINCIPAL,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId: tenant.id,
      emailVerifiedAt: new Date(),
      examDate: teacherExamDate,
      targetGrade: 6,
      country: 'IN',
      deletedAt: null,
    },
    create: {
      id: PRINCIPAL.id,
      email: PRINCIPAL.email,
      name: PRINCIPAL.name,
      passwordHash,
      role: UserRole.PRINCIPAL,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId: tenant.id,
      emailVerifiedAt: new Date(),
      examDate: teacherExamDate,
      targetGrade: 6,
      country: 'IN',
    },
  });

  const teacher = await prisma.user.upsert({
    where: { email: TEACHER.email },
    update: {
      name: TEACHER.name,
      passwordHash,
      role: UserRole.TEACHER,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId: tenant.id,
      emailVerifiedAt: new Date(),
      examDate: teacherExamDate,
      targetGrade: 6,
      country: 'IN',
      deletedAt: null,
    },
    create: {
      id: TEACHER.id,
      email: TEACHER.email,
      name: TEACHER.name,
      passwordHash,
      role: UserRole.TEACHER,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId: tenant.id,
      emailVerifiedAt: new Date(),
      examDate: teacherExamDate,
      targetGrade: 6,
      country: 'IN',
    },
  });

  const classRoom = await prisma.teacherClass.upsert({
    where: { id: CLASS_ID },
    update: {
      tenantId: tenant.id,
      teacherId: teacher.id,
      name: 'Testing',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_6,
      section: 'TEST',
      joinCode: JOIN_CODE,
      joinCodeEnabled: true,
      joinCodeExpiresAt: null,
      archivedAt: null,
    },
    create: {
      id: CLASS_ID,
      tenantId: tenant.id,
      teacherId: teacher.id,
      name: 'Testing',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_6,
      section: 'TEST',
      joinCode: JOIN_CODE,
      joinCodeEnabled: true,
    },
  });

  for (let i = 1; i <= STUDENT_COUNT; i += 1) {
    const student = studentSpec(i);
    const user = await prisma.user.upsert({
      where: { email: student.email },
      update: {
        name: student.name,
        passwordHash,
        role: UserRole.STUDENT,
        gradeLevel: GradeLevel.CLASS_6,
        schoolLevel: 'MIDDLE',
        studyGoal: 'SCHOOL',
        tenantId: tenant.id,
        emailVerifiedAt: new Date(),
        examDate,
        targetGrade: 6,
        country: 'IN',
        deletedAt: null,
      },
      create: {
        id: student.id,
        email: student.email,
        name: student.name,
        passwordHash,
        role: UserRole.STUDENT,
        gradeLevel: GradeLevel.CLASS_6,
        schoolLevel: 'MIDDLE',
        studyGoal: 'SCHOOL',
        tenantId: tenant.id,
        emailVerifiedAt: new Date(),
        examDate,
        targetGrade: 6,
        country: 'IN',
      },
    });

    await prisma.classEnrollment.upsert({
      where: {
        classId_studentId: {
          classId: classRoom.id,
          studentId: user.id,
        },
      },
      update: {
        status: ClassEnrollmentStatus.ACTIVE,
        archivedAt: null,
      },
      create: {
        classId: classRoom.id,
        studentId: user.id,
        status: ClassEnrollmentStatus.ACTIVE,
      },
    });
  }

  console.log('Corrector Test classroom ready.');
  console.log('');
  console.log('Credentials (password for all: password1234)');
  console.log(`  School:     ${tenant.name} (code ${tenant.code}, join token ${JOIN_TOKEN})`);
  console.log(`  Principal:  ${PRINCIPAL.email}`);
  console.log(`  Teacher:    ${TEACHER.email}`);
  console.log(`  Class:      ${classRoom.name} (${classRoom.id}), join code ${JOIN_CODE}`);
  console.log(`  Students:   student01.corrector@vedora.demo … student35.corrector@vedora.demo`);
  console.log('  Submit PDFs: npm run submit:corrector-test  (after the teacher publishes the paper)');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
