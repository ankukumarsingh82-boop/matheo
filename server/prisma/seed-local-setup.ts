import bcrypt from 'bcrypt';
import {
  ClassEnrollmentStatus,
  GradeLevel,
  UserRole,
  PrismaClient,
} from '@prisma/client';

const prisma = new PrismaClient();
const LOCAL_PASSWORD = 'password1234';

const TEACHER_ID = 'local-teacher-priya-verma';
const CLASS_ID = 'local-class-12a';
const JOIN_CODE = 'VED-12A1';

const teacherSeed = {
  id: TEACHER_ID,
  email: 'teacher@vedora.local',
  name: 'Priya Verma',
};

const studentSeeds = [
  { id: 'local-student-1', email: 'student1@vedora.local', name: 'Arjun Mehta' },
  { id: 'local-student-2', email: 'student2@vedora.local', name: 'Ananya Sharma' },
  { id: 'local-student-3', email: 'student3@vedora.local', name: 'Rohan Kapoor' },
  { id: 'local-student-4', email: 'student4@vedora.local', name: 'Isha Patel' },
];

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== '1') {
    console.error('Refusing to seed in production. Set ALLOW_PROD_SEED=1 to override.');
    process.exit(1);
  }

  console.log('Seeding local classroom setup...');
  const passwordHash = await bcrypt.hash(LOCAL_PASSWORD, 10);
  const examDate = new Date('2027-05-10T00:00:00.000Z');

  await prisma.user.upsert({
    where: { email: teacherSeed.email },
    update: {
      id: teacherSeed.id,
      name: teacherSeed.name,
      passwordHash,
      role: UserRole.TEACHER,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId: null,
      emailVerifiedAt: new Date(),
      examDate: new Date('2031-03-31T00:00:00.000Z'),
      targetGrade: 12,
    },
    create: {
      id: teacherSeed.id,
      email: teacherSeed.email,
      name: teacherSeed.name,
      passwordHash,
      role: UserRole.TEACHER,
      emailVerifiedAt: new Date(),
      examDate: new Date('2031-03-31T00:00:00.000Z'),
      targetGrade: 12,
    },
  });

  for (const student of studentSeeds) {
    await prisma.user.upsert({
      where: { email: student.email },
      update: {
        id: student.id,
        name: student.name,
        passwordHash,
        role: UserRole.STUDENT,
        gradeLevel: GradeLevel.CLASS_12,
        studyGoal: 'JEE',
        emailVerifiedAt: new Date(),
        examDate,
        targetGrade: 1,
      },
      create: {
        id: student.id,
        email: student.email,
        name: student.name,
        passwordHash,
        role: UserRole.STUDENT,
        gradeLevel: GradeLevel.CLASS_12,
        studyGoal: 'JEE',
        emailVerifiedAt: new Date(),
        examDate,
        targetGrade: 1,
      },
    });
  }

  const classRoom = await prisma.teacherClass.upsert({
    where: { id: CLASS_ID },
    update: {
      teacherId: teacherSeed.id,
      name: 'Class 12A',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      section: 'A',
      currentChapter: 'Relations and Functions',
      currentTopic: 'Relations and Functions',
      syllabusProgress: 10,
      joinCode: JOIN_CODE,
      joinCodeEnabled: true,
      joinCodeExpiresAt: null,
    },
    create: {
      id: CLASS_ID,
      teacherId: teacherSeed.id,
      name: 'Class 12A',
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      section: 'A',
      currentChapter: 'Relations and Functions',
      currentTopic: 'Relations and Functions',
      syllabusProgress: 10,
      joinCode: JOIN_CODE,
      joinCodeEnabled: true,
    },
  });

  for (const student of studentSeeds) {
    await prisma.classEnrollment.upsert({
      where: {
        classId_studentId: {
          classId: classRoom.id,
          studentId: student.id,
        },
      },
      update: {
        status: ClassEnrollmentStatus.ACTIVE,
        archivedAt: null,
      },
      create: {
        classId: classRoom.id,
        studentId: student.id,
        status: ClassEnrollmentStatus.ACTIVE,
      },
    });
  }

  const walkthroughStudent = await prisma.user.findUnique({
    where: { email: 'dev.student@vedora.local' },
    select: { id: true, email: true },
  });
  if (walkthroughStudent) {
    await prisma.classEnrollment.upsert({
      where: {
        classId_studentId: {
          classId: classRoom.id,
          studentId: walkthroughStudent.id,
        },
      },
      update: {
        status: ClassEnrollmentStatus.ACTIVE,
        archivedAt: null,
      },
      create: {
        classId: classRoom.id,
        studentId: walkthroughStudent.id,
        status: ClassEnrollmentStatus.ACTIVE,
      },
    });

    const raghavVectorClass = await prisma.teacherClass.findUnique({
      where: { joinCode: 'VED-12VA' },
      select: { id: true },
    });
    if (raghavVectorClass) {
      await prisma.classEnrollment.upsert({
        where: {
          classId_studentId: {
            classId: raghavVectorClass.id,
            studentId: walkthroughStudent.id,
          },
        },
        update: {
          status: ClassEnrollmentStatus.ACTIVE,
          archivedAt: null,
        },
        create: {
          classId: raghavVectorClass.id,
          studentId: walkthroughStudent.id,
          status: ClassEnrollmentStatus.ACTIVE,
        },
      });
    }
  }

  console.log('Local classroom setup complete.');
  console.log(`Teacher:  ${teacherSeed.email} / ${LOCAL_PASSWORD}`);
  for (const [index, student] of studentSeeds.entries()) {
    console.log(`Student${index + 1}: ${student.email} / ${LOCAL_PASSWORD}`);
  }
  if (walkthroughStudent) {
    console.log(`Walkthrough student enrolled: ${walkthroughStudent.email}`);
  }
  console.log(`Class:    Class 12A (${CLASS_ID})`);
  console.log(`Join code: ${JOIN_CODE}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
