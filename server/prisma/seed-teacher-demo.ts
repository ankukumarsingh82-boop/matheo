import bcrypt from 'bcrypt';
import {
  AssignmentStatus,
  AssignmentSubmissionStatus,
  ClassEnrollmentStatus,
  Difficulty,
  ErrorCode,
  GradeLevel,
  KnowledgeSourceKind,
  KnowledgeSourceScope,
  LessonPlanBlockKind,
  LessonPlanStatus,
  MasteryTrend,
  MasteryUpdateSource,
  SessionContext,
  UserRole,
  WorksheetDraftStatus,
  WorksheetQuestionKind,
  WorksheetSourceKind,
} from '@prisma/client';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const DEMO_PASSWORD = 'password1234';
const tenantId = 'demo-tenant-vedora';
const unitId = 'demo-unit-class-12-mathematics';

type DemoClassSeed = {
  id: string;
  name: string;
  code: string;
  topic: string;
  chapter: string;
};

type DemoTeacherSeed = {
  id: string;
  name: string;
  email: string;
  classes: DemoClassSeed[];
};

const teacherSeeds: DemoTeacherSeed[] = [
  {
    id: 'demo-teacher-kavita-sharma',
    name: 'Kavita Sharma',
    email: 'kavita.teacher@vedora.demo',
    classes: [
      { id: 'relations-functions', name: 'Class 12A Relations and Functions', code: 'VED-12RF', topic: 'Relations and Functions', chapter: 'Relations and Functions' },
      { id: 'inverse-trigonometry', name: 'Class 12B Inverse Trigonometry', code: 'VED-12IT', topic: 'Inverse Trigonometric Functions', chapter: 'Inverse Trigonometric Functions' },
      { id: 'matrices', name: 'Class 12C Matrices', code: 'VED-12MT', topic: 'Matrices', chapter: 'Matrices' },
      { id: 'determinants', name: 'Class 12D Determinants', code: 'VED-12DT', topic: 'Determinants', chapter: 'Determinants' },
      { id: 'continuity-differentiability', name: 'Class 12E Continuity and Differentiability', code: 'VED-12CD', topic: 'Continuity and Differentiability', chapter: 'Continuity and Differentiability' },
      { id: 'applications-derivatives', name: 'Class 12F Applications of Derivatives', code: 'VED-12AD', topic: 'Applications of Derivatives', chapter: 'Applications of Derivatives' },
    ],
  },
  {
    id: 'demo-teacher-raghav-menon',
    name: 'Raghav Menon',
    email: 'raghav.teacher@vedora.demo',
    classes: [
      { id: 'integrals', name: 'Class 12A Integrals', code: 'VED-12IG', topic: 'Integrals', chapter: 'Integrals' },
      { id: 'applications-integrals', name: 'Class 12B Applications of Integrals', code: 'VED-12AI', topic: 'Applications of Integrals', chapter: 'Applications of Integrals' },
      { id: 'differential-equations', name: 'Class 12C Differential Equations', code: 'VED-12DE', topic: 'Differential Equations', chapter: 'Differential Equations' },
      { id: 'vector-algebra', name: 'Class 12D Vector Algebra', code: 'VED-12VA', topic: 'Vector Algebra', chapter: 'Vector Algebra' },
      { id: 'three-dimensional-geometry', name: 'Class 12E Three Dimensional Geometry', code: 'VED-123D', topic: 'Three Dimensional Geometry', chapter: 'Three Dimensional Geometry' },
      { id: 'probability', name: 'Class 12F Probability', code: 'VED-12PB', topic: 'Probability', chapter: 'Probability' },
    ],
  },
];

const firstNames = [
  'Aarav', 'Vihaan', 'Aditya', 'Ishaan', 'Arjun', 'Reyansh', 'Krish', 'Aniket', 'Yuvraj', 'Siddharth',
  'Ananya', 'Diya', 'Ira', 'Myra', 'Aadhya', 'Saanvi', 'Riya', 'Kiara', 'Prisha', 'Navya',
];

const lastNames = [
  'Sharma', 'Verma', 'Gupta', 'Agarwal', 'Jain', 'Patel', 'Singh', 'Mehta', 'Nair', 'Menon',
  'Iyer', 'Reddy', 'Kulkarni', 'Joshi', 'Chopra', 'Bhatia', 'Saxena', 'Malhotra', 'Kapoor', 'Pillai',
];

function titleCaseSectionLabel(index: number) {
  return String.fromCharCode(65 + index);
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function teacherClassId(teacherId: string, classId: string) {
  return `demo-class-${teacherId}-${classId}`;
}

function studentId(classId: string, index: number) {
  return `demo-student-${classId}-${String(index + 1).padStart(2, '0')}`;
}

function studentEmail(classId: string, index: number) {
  return `${slug(classId)}.${String(index + 1).padStart(2, '0')}@vedora.demo`;
}

function studentName(index: number) {
  const first = firstNames[index % firstNames.length];
  const last = lastNames[Math.floor(index / firstNames.length) % lastNames.length];
  return `${first} ${last}`;
}

function chapterCodeFromTopic(topic: string) {
  return slug(topic).replace(/-/g, '_');
}

function conceptSeedsForTopic(topic: string) {
  const base = chapterCodeFromTopic(topic);
  return [
    {
      id: `demo-concept-${base}-core`,
      code: `${base}_core`,
      name: `${topic} Core`,
    },
    {
      id: `demo-concept-${base}-application`,
      code: `${base}_application`,
      name: `${topic} Application`,
    },
  ];
}

function assignmentStatusForIndex(index: number) {
  return [AssignmentStatus.DRAFT, AssignmentStatus.PUBLISHED, AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED][index];
}

function assignmentTitle(topic: string, index: number) {
  return [
    `${topic} Drill Draft`,
    `${topic} Homework Set 1`,
    `${topic} Homework Set 2`,
    `${topic} Review Archive`,
  ][index];
}

function recentDate(daysAgo: number, hour = 10) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, 0, 0, 0);
  return date;
}

async function ensureTenant() {
  return prisma.tenant.upsert({
    where: { id: tenantId },
    update: {
      name: 'Vedora Demo Institute',
      code: 'vedora-demo',
      joinToken: 'vedora-demo-join',
      contactEmail: 'hello@vedora.demo',
      status: 'active',
    },
    create: {
      id: tenantId,
      name: 'Vedora Demo Institute',
      code: 'vedora-demo',
      joinToken: 'vedora-demo-join',
      contactEmail: 'hello@vedora.demo',
      status: 'active',
    },
  });
}

async function ensureUnit() {
  await prisma.unit.upsert({
    where: { id: unitId },
    update: {
      name: 'Vedora Demo Class 12 Mathematics',
      order: 120,
      gradeLevels: [GradeLevel.CLASS_12],
    },
    create: {
      id: unitId,
      name: 'Vedora Demo Class 12 Mathematics',
      order: 120,
      gradeLevels: [GradeLevel.CLASS_12],
    },
  });
}

async function ensureTeacher(id: string, name: string, email: string, passwordHash: string) {
  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name,
      passwordHash,
      role: UserRole.TEACHER,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId,
      emailVerifiedAt: new Date(),
      examDate: new Date('2031-03-31T00:00:00.000Z'),
      targetGrade: 12,
      country: 'IN',
      deletedAt: null,
    },
    create: {
      id,
      email,
      passwordHash,
      name,
      role: UserRole.TEACHER,
      gradeLevel: null,
      schoolLevel: null,
      studyGoal: null,
      tenantId,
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
      draft: { name, role: UserRole.TEACHER },
      completedAt: new Date(),
    },
    create: {
      userId: user.id,
      entryPoint: 'email',
      currentStep: 'done',
      screensViewed: ['account', 'role', 'done'],
      draft: { name, role: UserRole.TEACHER },
      completedAt: new Date(),
    },
  });

  return user;
}

async function ensureStudent(classSeed: DemoClassSeed, index: number, passwordHash: string) {
  const email = studentEmail(classSeed.id, index);
  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name: studentName(index),
      passwordHash,
      role: UserRole.STUDENT,
      gradeLevel: GradeLevel.CLASS_12,
      schoolLevel: 'HIGH',
      studyGoal: 'BOARD',
      tenantId,
      emailVerifiedAt: new Date(),
      examDate: new Date('2027-03-15T00:00:00.000Z'),
      targetGrade: 12,
      country: 'IN',
      deletedAt: null,
    },
    create: {
      id: studentId(classSeed.id, index),
      email,
      passwordHash,
      name: studentName(index),
      role: UserRole.STUDENT,
      gradeLevel: GradeLevel.CLASS_12,
      schoolLevel: 'HIGH',
      studyGoal: 'BOARD',
      tenantId,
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

async function ensureConceptsAndProblems(classSeed: DemoClassSeed) {
  const subUnitId = `demo-subunit-${classSeed.id}`;
  await prisma.subUnit.upsert({
    where: { id: subUnitId },
    update: {
      unitId,
      name: classSeed.topic,
      order: 1,
    },
    create: {
      id: subUnitId,
      unitId,
      name: classSeed.topic,
      order: 1,
    },
  });

  const concepts = conceptSeedsForTopic(classSeed.topic);
  for (const [index, conceptSeed] of concepts.entries()) {
    await prisma.concept.upsert({
      where: { id: conceptSeed.id },
      update: {
        code: conceptSeed.code,
        name: conceptSeed.name,
        subject: 'math',
        gradeLevel: GradeLevel.CLASS_12,
        unitId,
      },
      create: {
        id: conceptSeed.id,
        code: conceptSeed.code,
        name: conceptSeed.name,
        subject: 'math',
        gradeLevel: GradeLevel.CLASS_12,
        unitId,
      },
    });

    const problemId = `demo-problem-${classSeed.id}-${index + 1}`;
    await prisma.problem.upsert({
      where: { id: problemId },
      update: {
        source: `Vedora ${classSeed.topic} Demo Q${index + 1}`,
        unitId,
        subUnitId,
        difficulty: index === 0 ? Difficulty.MIDDLE : Difficulty.UPPER_MIDDLE,
        difficultyLevel: index === 0 ? 3 : 4,
        body: `Class 12 ${classSeed.topic}: solve guided problem ${index + 1} and justify each theorem step.`,
        formula: `Demo formula ${index + 1}`,
        concept: conceptSeed.name,
        answer: `Demo answer ${index + 1}`,
        hint: `Recall the ${classSeed.topic} method before you begin.`,
        expectedSolutionSteps: {
          steps: [
            `Interpret the ${classSeed.topic} question carefully.`,
            'State the theorem or rule in notation.',
            'Show the algebraic simplification clearly.',
          ],
        },
        commonErrorCodes: [ErrorCode.CALC, ErrorCode.MISINTERPRETATION, ErrorCode.MISSING_THEOREM],
        expectedTimeSec: 240,
      },
      create: {
        id: problemId,
        source: `Vedora ${classSeed.topic} Demo Q${index + 1}`,
        unitId,
        subUnitId,
        difficulty: index === 0 ? Difficulty.MIDDLE : Difficulty.UPPER_MIDDLE,
        difficultyLevel: index === 0 ? 3 : 4,
        body: `Class 12 ${classSeed.topic}: solve guided problem ${index + 1} and justify each theorem step.`,
        formula: `Demo formula ${index + 1}`,
        concept: conceptSeed.name,
        answer: `Demo answer ${index + 1}`,
        hint: `Recall the ${classSeed.topic} method before you begin.`,
        expectedSolutionSteps: {
          steps: [
            `Interpret the ${classSeed.topic} question carefully.`,
            'State the theorem or rule in notation.',
            'Show the algebraic simplification clearly.',
          ],
        },
        commonErrorCodes: [ErrorCode.CALC, ErrorCode.MISINTERPRETATION, ErrorCode.MISSING_THEOREM],
        expectedTimeSec: 240,
      },
    });

    await prisma.problemConcept.upsert({
      where: { problemId_conceptId: { problemId, conceptId: conceptSeed.id } },
      update: { weight: 1 },
      create: { problemId, conceptId: conceptSeed.id, weight: 1 },
    });
  }

  return concepts;
}

async function ensureGlobalKnowledge(classSeed: DemoClassSeed) {
  await prisma.classKnowledgeItem.upsert({
    where: { id: `demo-global-knowledge-${classSeed.id}-ncert` },
    update: {
      tenantId,
      classId: null,
      createdById: null,
      kind: KnowledgeSourceKind.NCERT,
      scope: KnowledgeSourceScope.GLOBAL,
      title: `NCERT ${classSeed.chapter} Reference`,
      description: `Canonical NCERT notes for ${classSeed.chapter}.`,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      chapter: classSeed.chapter,
      topic: classSeed.topic,
      sourceLabel: 'NCERT Class 12 Mathematics',
      textContent: `Important NCERT anchors for ${classSeed.topic}, including key definitions and worked examples.`,
      metadata: { seeded: true, library: 'ncert' },
    },
    create: {
      id: `demo-global-knowledge-${classSeed.id}-ncert`,
      tenantId,
      kind: KnowledgeSourceKind.NCERT,
      scope: KnowledgeSourceScope.GLOBAL,
      title: `NCERT ${classSeed.chapter} Reference`,
      description: `Canonical NCERT notes for ${classSeed.chapter}.`,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      chapter: classSeed.chapter,
      topic: classSeed.topic,
      sourceLabel: 'NCERT Class 12 Mathematics',
      textContent: `Important NCERT anchors for ${classSeed.topic}, including key definitions and worked examples.`,
      metadata: { seeded: true, library: 'ncert' },
    },
  });

  await prisma.classKnowledgeItem.upsert({
    where: { id: `demo-global-knowledge-${classSeed.id}-exemplar` },
    update: {
      tenantId,
      classId: null,
      createdById: null,
      kind: KnowledgeSourceKind.NCERT_EXEMPLAR,
      scope: KnowledgeSourceScope.GLOBAL,
      title: `NCERT Exemplar ${classSeed.chapter} Drill`,
      description: `Exemplar-style challenge prompts for ${classSeed.chapter}.`,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      chapter: classSeed.chapter,
      topic: classSeed.topic,
      sourceLabel: 'NCERT Exemplar Class 12',
      textContent: `Exemplar drill patterns for ${classSeed.topic} with reasoning-heavy prompts and follow-up practice.`,
      metadata: { seeded: true, library: 'ncert-exemplar' },
    },
    create: {
      id: `demo-global-knowledge-${classSeed.id}-exemplar`,
      tenantId,
      kind: KnowledgeSourceKind.NCERT_EXEMPLAR,
      scope: KnowledgeSourceScope.GLOBAL,
      title: `NCERT Exemplar ${classSeed.chapter} Drill`,
      description: `Exemplar-style challenge prompts for ${classSeed.chapter}.`,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      chapter: classSeed.chapter,
      topic: classSeed.topic,
      sourceLabel: 'NCERT Exemplar Class 12',
      textContent: `Exemplar drill patterns for ${classSeed.topic} with reasoning-heavy prompts and follow-up practice.`,
      metadata: { seeded: true, library: 'ncert-exemplar' },
    },
  });
}

async function seedClassArtifacts(teacherId: string, classSeed: DemoClassSeed, classRoomId: string, concepts: Array<{ id: string; name: string }>, students: Array<{ id: string; name: string; email: string }>) {
  await prisma.teacherClass.upsert({
    where: { id: classRoomId },
    update: {
      tenantId,
      teacherId,
      name: classSeed.name,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      section: titleCaseSectionLabel(teacherSeeds.flatMap((teacher) => teacher.classes).findIndex((entry) => entry.id === classSeed.id) % 6),
      description: `${classSeed.topic} live demo class in Vedora.`,
      joinCode: classSeed.code,
      joinCodeEnabled: true,
      joinCodeExpiresAt: null,
      archivedAt: null,
    },
    create: {
      id: classRoomId,
      tenantId,
      teacherId,
      name: classSeed.name,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      section: titleCaseSectionLabel(teacherSeeds.flatMap((teacher) => teacher.classes).findIndex((entry) => entry.id === classSeed.id) % 6),
      description: `${classSeed.topic} live demo class in Vedora.`,
      joinCode: classSeed.code,
      joinCodeEnabled: true,
    },
  });

  for (const student of students) {
    await prisma.classEnrollment.upsert({
      where: { classId_studentId: { classId: classRoomId, studentId: student.id } },
      update: { status: ClassEnrollmentStatus.ACTIVE, archivedAt: null },
      create: { classId: classRoomId, studentId: student.id, status: ClassEnrollmentStatus.ACTIVE },
    });
  }

  for (let announcementIndex = 0; announcementIndex < 3; announcementIndex += 1) {
    await prisma.classAnnouncement.upsert({
      where: { id: `demo-announcement-${classSeed.id}-${announcementIndex + 1}` },
      update: {
        classId: classRoomId,
        teacherId,
        title: [
          `${classSeed.topic} checkpoint coming up`,
          `Notebook review for ${classSeed.topic}`,
          `${classSeed.topic} doubt-clearing window`,
        ][announcementIndex],
        body: [
          `We will review common ${classSeed.topic} mistakes in the next class. Bring your worked solutions.`,
          `Upload or bring the latest homework copy so we can compare notation and theorem statements.`,
          `Focus on interpretation, notation, and theorem-writing before the next worksheet.`,
        ][announcementIndex],
        pinned: announcementIndex === 0,
        publishedAt: recentDate(announcementIndex + 1, 11 + announcementIndex),
        expiresAt: null,
      },
      create: {
        id: `demo-announcement-${classSeed.id}-${announcementIndex + 1}`,
        classId: classRoomId,
        teacherId,
        title: [
          `${classSeed.topic} checkpoint coming up`,
          `Notebook review for ${classSeed.topic}`,
          `${classSeed.topic} doubt-clearing window`,
        ][announcementIndex],
        body: [
          `We will review common ${classSeed.topic} mistakes in the next class. Bring your worked solutions.`,
          `Upload or bring the latest homework copy so we can compare notation and theorem statements.`,
          `Focus on interpretation, notation, and theorem-writing before the next worksheet.`,
        ][announcementIndex],
        pinned: announcementIndex === 0,
        publishedAt: recentDate(announcementIndex + 1, 11 + announcementIndex),
      },
    });
  }

  await prisma.classKnowledgeItem.upsert({
    where: { id: `demo-class-knowledge-${classSeed.id}-note` },
    update: {
      tenantId,
      classId: classRoomId,
      createdById: teacherId,
      kind: KnowledgeSourceKind.TEACHER_NOTE,
      scope: KnowledgeSourceScope.CLASS,
      title: `${classSeed.topic} teacher note`,
      description: `Classroom note for ${classSeed.topic}.`,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      chapter: classSeed.chapter,
      topic: classSeed.topic,
      sourceLabel: 'Vedora teacher note',
      textContent: `Use this note to emphasise theorem statements, notation discipline, and interpretation checks for ${classSeed.topic}.`,
      metadata: { seeded: true, type: 'teacher-note' },
    },
    create: {
      id: `demo-class-knowledge-${classSeed.id}-note`,
      tenantId,
      classId: classRoomId,
      createdById: teacherId,
      kind: KnowledgeSourceKind.TEACHER_NOTE,
      scope: KnowledgeSourceScope.CLASS,
      title: `${classSeed.topic} teacher note`,
      description: `Classroom note for ${classSeed.topic}.`,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      chapter: classSeed.chapter,
      topic: classSeed.topic,
      sourceLabel: 'Vedora teacher note',
      textContent: `Use this note to emphasise theorem statements, notation discipline, and interpretation checks for ${classSeed.topic}.`,
      metadata: { seeded: true, type: 'teacher-note' },
    },
  });

  await prisma.classKnowledgeItem.upsert({
    where: { id: `demo-class-knowledge-${classSeed.id}-pdf` },
    update: {
      tenantId,
      classId: classRoomId,
      createdById: teacherId,
      kind: KnowledgeSourceKind.TEACHER_PDF,
      scope: KnowledgeSourceScope.CLASS,
      title: `${classSeed.topic} worksheet source`,
      description: `Uploaded classroom source for ${classSeed.topic}.`,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      chapter: classSeed.chapter,
      topic: classSeed.topic,
      sourceLabel: 'Vedora uploaded worksheet',
      fileUrl: `https://vedora.demo/assets/${slug(classSeed.id)}.pdf`,
      fileName: `${slug(classSeed.id)}.pdf`,
      mimeType: 'application/pdf',
      metadata: { seeded: true, type: 'teacher-pdf' },
    },
    create: {
      id: `demo-class-knowledge-${classSeed.id}-pdf`,
      tenantId,
      classId: classRoomId,
      createdById: teacherId,
      kind: KnowledgeSourceKind.TEACHER_PDF,
      scope: KnowledgeSourceScope.CLASS,
      title: `${classSeed.topic} worksheet source`,
      description: `Uploaded classroom source for ${classSeed.topic}.`,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      chapter: classSeed.chapter,
      topic: classSeed.topic,
      sourceLabel: 'Vedora uploaded worksheet',
      fileUrl: `https://vedora.demo/assets/${slug(classSeed.id)}.pdf`,
      fileName: `${slug(classSeed.id)}.pdf`,
      mimeType: 'application/pdf',
      metadata: { seeded: true, type: 'teacher-pdf' },
    },
  });

  for (let worksheetIndex = 0; worksheetIndex < 2; worksheetIndex += 1) {
    const worksheetId = `demo-worksheet-${classSeed.id}-${worksheetIndex + 1}`;
    await prisma.worksheetDraft.upsert({
      where: { id: worksheetId },
      update: {
        tenantId,
        classId: classRoomId,
        teacherId,
        title: worksheetIndex === 0 ? `${classSeed.topic} NCERT Editable Draft` : `${classSeed.topic} Practice Upload`,
        sourceKind: worksheetIndex === 0 ? WorksheetSourceKind.NCERT : WorksheetSourceKind.TEACHER_UPLOAD,
        subject: 'math',
        gradeLevel: GradeLevel.CLASS_12,
        bookLabel: worksheetIndex === 0 ? 'NCERT' : 'Teacher Upload',
        chapterLabel: classSeed.chapter,
        exerciseLabel: worksheetIndex === 0 ? 'Exercise 1' : 'Self Worksheet',
        instructions: `Solve every ${classSeed.topic} question with full working and notation.`,
        uploadedFileUrl: worksheetIndex === 1 ? `https://vedora.demo/uploads/${slug(classSeed.id)}-worksheet.pdf` : null,
        uploadedFileName: worksheetIndex === 1 ? `${slug(classSeed.id)}-worksheet.pdf` : null,
        status: worksheetIndex === 0 ? WorksheetDraftStatus.READY : WorksheetDraftStatus.DRAFT,
        publishedAt: worksheetIndex === 0 ? recentDate(1, 9) : null,
        metadata: { seeded: true, source: worksheetIndex === 0 ? 'ncert' : 'upload' },
      },
      create: {
        id: worksheetId,
        tenantId,
        classId: classRoomId,
        teacherId,
        title: worksheetIndex === 0 ? `${classSeed.topic} NCERT Editable Draft` : `${classSeed.topic} Practice Upload`,
        sourceKind: worksheetIndex === 0 ? WorksheetSourceKind.NCERT : WorksheetSourceKind.TEACHER_UPLOAD,
        subject: 'math',
        gradeLevel: GradeLevel.CLASS_12,
        bookLabel: worksheetIndex === 0 ? 'NCERT' : 'Teacher Upload',
        chapterLabel: classSeed.chapter,
        exerciseLabel: worksheetIndex === 0 ? 'Exercise 1' : 'Self Worksheet',
        instructions: `Solve every ${classSeed.topic} question with full working and notation.`,
        uploadedFileUrl: worksheetIndex === 1 ? `https://vedora.demo/uploads/${slug(classSeed.id)}-worksheet.pdf` : null,
        uploadedFileName: worksheetIndex === 1 ? `${slug(classSeed.id)}-worksheet.pdf` : null,
        status: worksheetIndex === 0 ? WorksheetDraftStatus.READY : WorksheetDraftStatus.DRAFT,
        publishedAt: worksheetIndex === 0 ? recentDate(1, 9) : null,
        metadata: { seeded: true, source: worksheetIndex === 0 ? 'ncert' : 'upload' },
      },
    });

    for (let questionIndex = 0; questionIndex < 3; questionIndex += 1) {
      await prisma.worksheetQuestion.upsert({
        where: { worksheetDraftId_position: { worksheetDraftId: worksheetId, position: questionIndex } },
        update: {
          kind: questionIndex === 2 ? WorksheetQuestionKind.LONG_ANSWER : WorksheetQuestionKind.SHORT_ANSWER,
          questionRef: `Q${questionIndex + 1}`,
          prompt: `${classSeed.topic}: answer editable prompt ${questionIndex + 1}.`,
          answer: null,
          marks: questionIndex === 2 ? 5 : 3,
          sourceLabel: `${classSeed.chapter} · ${worksheetIndex === 0 ? 'NCERT' : 'Upload'}`,
          metadata: { seeded: true, worksheetIndex, questionIndex },
        },
        create: {
          id: `${worksheetId}-question-${questionIndex + 1}`,
          worksheetDraftId: worksheetId,
          position: questionIndex,
          kind: questionIndex === 2 ? WorksheetQuestionKind.LONG_ANSWER : WorksheetQuestionKind.SHORT_ANSWER,
          questionRef: `Q${questionIndex + 1}`,
          prompt: `${classSeed.topic}: answer editable prompt ${questionIndex + 1}.`,
          answer: null,
          marks: questionIndex === 2 ? 5 : 3,
          sourceLabel: `${classSeed.chapter} · ${worksheetIndex === 0 ? 'NCERT' : 'Upload'}`,
          metadata: { seeded: true, worksheetIndex, questionIndex },
        },
      });
    }
  }

  const lessonPlanId = `demo-lesson-plan-${classSeed.id}`;
  await prisma.lessonPlanDraft.upsert({
    where: { id: lessonPlanId },
    update: {
      tenantId,
      classId: classRoomId,
      teacherId,
      title: `${classSeed.topic} Command-Center Lesson Plan`,
      topic: classSeed.topic,
      gradeLevel: GradeLevel.CLASS_12,
      durationMin: 50,
      status: LessonPlanStatus.READY,
      teachingGoal: `Strengthen theorem use and interpretation in ${classSeed.topic}.`,
      homeworkNote: `Finish the ${classSeed.topic} worksheet and upload the answer copy.`,
      metadata: { seeded: true, emphasis: 'notation-and-theorem' },
    },
    create: {
      id: lessonPlanId,
      tenantId,
      classId: classRoomId,
      teacherId,
      title: `${classSeed.topic} Command-Center Lesson Plan`,
      topic: classSeed.topic,
      gradeLevel: GradeLevel.CLASS_12,
      durationMin: 50,
      status: LessonPlanStatus.READY,
      teachingGoal: `Strengthen theorem use and interpretation in ${classSeed.topic}.`,
      homeworkNote: `Finish the ${classSeed.topic} worksheet and upload the answer copy.`,
      metadata: { seeded: true, emphasis: 'notation-and-theorem' },
    },
  });

  const lessonBlocks = [
    { kind: LessonPlanBlockKind.OBJECTIVE, title: 'Objective', body: `Students identify the key step in ${classSeed.topic}.`, durationMin: 5 },
    { kind: LessonPlanBlockKind.WARMUP, title: 'Warm-up', body: `Recall the last ${classSeed.topic} pattern and common slips.`, durationMin: 8 },
    { kind: LessonPlanBlockKind.EXPLAIN, title: 'Explain', body: `Model one complete ${classSeed.topic} solution with theorem statement.`, durationMin: 14 },
    { kind: LessonPlanBlockKind.GUIDED_PRACTICE, title: 'Guided practice', body: `Work through two graded prompts in pairs.`, durationMin: 12 },
    { kind: LessonPlanBlockKind.HOMEWORK, title: 'Homework', body: `Publish the ready worksheet as homework.`, durationMin: 5 },
  ];
  for (const [blockIndex, block] of lessonBlocks.entries()) {
    await prisma.lessonPlanBlock.upsert({
      where: { lessonPlanDraftId_position: { lessonPlanDraftId: lessonPlanId, position: blockIndex } },
      update: {
        kind: block.kind,
        title: block.title,
        body: block.body,
        durationMin: block.durationMin,
        metadata: { seeded: true, blockIndex },
      },
      create: {
        id: `${lessonPlanId}-block-${blockIndex + 1}`,
        lessonPlanDraftId: lessonPlanId,
        position: blockIndex,
        kind: block.kind,
        title: block.title,
        body: block.body,
        durationMin: block.durationMin,
        metadata: { seeded: true, blockIndex },
      },
    });
  }

  for (let assignmentIndex = 0; assignmentIndex < 4; assignmentIndex += 1) {
    const assignmentId = `demo-assignment-${classSeed.id}-${assignmentIndex + 1}`;
    const status = assignmentStatusForIndex(assignmentIndex);
    const totalMarks = assignmentIndex === 0 ? 15 : assignmentIndex === 3 ? 20 : 25;
    await prisma.classAssignment.upsert({
      where: { id: assignmentId },
      update: {
        tenantId,
        classId: classRoomId,
        createdById: teacherId,
        worksheetDraftId: assignmentIndex === 1 ? `demo-worksheet-${classSeed.id}-1` : null,
        title: assignmentTitle(classSeed.topic, assignmentIndex),
        instructions: `Complete the ${classSeed.topic} set with clear notation and theorem references.`,
        kind: assignmentIndex === 3 ? 'PDF' : 'TEXT',
        status,
        fileUrl: assignmentIndex === 3 ? `https://vedora.demo/assets/${slug(classSeed.id)}-review.pdf` : null,
        fileName: assignmentIndex === 3 ? `${slug(classSeed.id)}-review.pdf` : null,
        mimeType: assignmentIndex === 3 ? 'application/pdf' : null,
        totalMarks,
        dueAt: status === AssignmentStatus.DRAFT ? null : recentDate(-(assignmentIndex + 1), 17),
        publishedAt: status === AssignmentStatus.PUBLISHED || status === AssignmentStatus.CLOSED ? recentDate(assignmentIndex + 2, 8) : null,
        closedAt: status === AssignmentStatus.CLOSED ? recentDate(1, 18) : null,
      },
      create: {
        id: assignmentId,
        tenantId,
        classId: classRoomId,
        createdById: teacherId,
        worksheetDraftId: assignmentIndex === 1 ? `demo-worksheet-${classSeed.id}-1` : null,
        title: assignmentTitle(classSeed.topic, assignmentIndex),
        instructions: `Complete the ${classSeed.topic} set with clear notation and theorem references.`,
        kind: assignmentIndex === 3 ? 'PDF' : 'TEXT',
        status,
        fileUrl: assignmentIndex === 3 ? `https://vedora.demo/assets/${slug(classSeed.id)}-review.pdf` : null,
        fileName: assignmentIndex === 3 ? `${slug(classSeed.id)}-review.pdf` : null,
        mimeType: assignmentIndex === 3 ? 'application/pdf' : null,
        totalMarks,
        dueAt: status === AssignmentStatus.DRAFT ? null : recentDate(-(assignmentIndex + 1), 17),
        publishedAt: status === AssignmentStatus.PUBLISHED || status === AssignmentStatus.CLOSED ? recentDate(assignmentIndex + 2, 8) : null,
        closedAt: status === AssignmentStatus.CLOSED ? recentDate(1, 18) : null,
      },
    });

    if (status === AssignmentStatus.DRAFT) {
      continue;
    }

    for (const [studentIndex, student] of students.entries()) {
      const submissionMode = assignmentIndex === 1
        ? studentIndex < 18 ? AssignmentSubmissionStatus.GRADED : studentIndex < 28 ? AssignmentSubmissionStatus.SUBMITTED : AssignmentSubmissionStatus.NOT_STARTED
        : assignmentIndex === 2
          ? studentIndex < 24 ? AssignmentSubmissionStatus.GRADED : studentIndex < 34 ? AssignmentSubmissionStatus.SUBMITTED : AssignmentSubmissionStatus.NOT_STARTED
          : studentIndex < 34 ? AssignmentSubmissionStatus.GRADED : AssignmentSubmissionStatus.SUBMITTED;

      const marksScored = submissionMode === AssignmentSubmissionStatus.NOT_STARTED
        ? null
        : Math.max(6, totalMarks - ((studentIndex + assignmentIndex) % 7) * 2);

      await prisma.assignmentSubmission.upsert({
        where: { assignmentId_studentId: { assignmentId, studentId: student.id } },
        update: {
          status: submissionMode,
          answerText: submissionMode === AssignmentSubmissionStatus.NOT_STARTED ? null : `${student.name} submitted ${classSeed.topic} working.`,
          marksScored,
          maxMarks: totalMarks,
          gradedById: submissionMode === AssignmentSubmissionStatus.GRADED ? teacherId : null,
          teacherNote: submissionMode === AssignmentSubmissionStatus.NOT_STARTED ? null : `Focus on theorem statements in ${classSeed.topic}.`,
          submittedAt: submissionMode === AssignmentSubmissionStatus.NOT_STARTED ? null : recentDate((studentIndex % 5) + assignmentIndex, 15),
          gradedAt: submissionMode === AssignmentSubmissionStatus.GRADED ? recentDate(studentIndex % 3, 19) : null,
        },
        create: {
          id: `demo-submission-${assignmentId}-${student.id}`,
          assignmentId,
          studentId: student.id,
          status: submissionMode,
          answerText: submissionMode === AssignmentSubmissionStatus.NOT_STARTED ? null : `${student.name} submitted ${classSeed.topic} working.`,
          marksScored,
          maxMarks: totalMarks,
          gradedById: submissionMode === AssignmentSubmissionStatus.GRADED ? teacherId : null,
          teacherNote: submissionMode === AssignmentSubmissionStatus.NOT_STARTED ? null : `Focus on theorem statements in ${classSeed.topic}.`,
          submittedAt: submissionMode === AssignmentSubmissionStatus.NOT_STARTED ? null : recentDate((studentIndex % 5) + assignmentIndex, 15),
          gradedAt: submissionMode === AssignmentSubmissionStatus.GRADED ? recentDate(studentIndex % 3, 19) : null,
        },
      });

      if (submissionMode !== AssignmentSubmissionStatus.NOT_STARTED && studentIndex < 12) {
        const submissionId = `demo-submission-${assignmentId}-${student.id}`;
        await prisma.studentAnswerCopy.upsert({
          where: { id: `demo-copy-${assignmentId}-${student.id}` },
          update: {
            submissionId,
            attemptId: null,
            uploadedById: student.id,
            kind: 'PDF',
            fileUrl: `https://vedora.demo/answer-copies/${assignmentId}/${student.id}.pdf`,
            fileName: `${slug(student.name)}-${slug(classSeed.id)}.pdf`,
            mimeType: 'application/pdf',
            textContent: `${student.name} handwritten copy for ${classSeed.topic}.`,
            ocrText: `OCR summary for ${student.name} on ${classSeed.topic}.`,
            pageCount: 2,
            metadata: { seeded: true, source: 'submission' },
          },
          create: {
            id: `demo-copy-${assignmentId}-${student.id}`,
            submissionId,
            uploadedById: student.id,
            kind: 'PDF',
            fileUrl: `https://vedora.demo/answer-copies/${assignmentId}/${student.id}.pdf`,
            fileName: `${slug(student.name)}-${slug(classSeed.id)}.pdf`,
            mimeType: 'application/pdf',
            textContent: `${student.name} handwritten copy for ${classSeed.topic}.`,
            ocrText: `OCR summary for ${student.name} on ${classSeed.topic}.`,
            pageCount: 2,
            metadata: { seeded: true, source: 'submission' },
          },
        });
      }
    }
  }

  const problemIds = [`demo-problem-${classSeed.id}-1`, `demo-problem-${classSeed.id}-2`];
  for (const [studentIndex, student] of students.entries()) {
    for (const [conceptIndex, concept] of concepts.entries()) {
      const masteryScore = 24 + ((studentIndex * 9 + conceptIndex * 7) % 58);
      const isVeryWeak = masteryScore < 35;
      const isWeak = masteryScore < 60;
      await prisma.masteryTrajectory.upsert({
        where: { userId_conceptId: { userId: student.id, conceptId: concept.id } },
        update: {
          tenantId,
          masteryScore,
          confidenceInterval: 4.2,
          trend: masteryScore < 40 ? MasteryTrend.DOWN : masteryScore < 62 ? MasteryTrend.STABLE : MasteryTrend.UP,
          evidenceCount: 5 + (studentIndex % 4),
          recentAccuracy: Number(((masteryScore / 100) * 0.92).toFixed(2)),
          averageResponseTimeSec: 140 + ((studentIndex + conceptIndex) % 6) * 18,
          hintUsageRate: Number((0.18 + ((studentIndex + conceptIndex) % 5) * 0.07).toFixed(2)),
          confidenceGap: isVeryWeak ? -0.22 : isWeak ? -0.08 : 0.05,
          lastAttemptAt: recentDate(studentIndex % 5, 14),
          updatedBy: masteryScore < 50 ? MasteryUpdateSource.HYBRID : MasteryUpdateSource.RULE_BASED,
        },
        create: {
          id: `demo-mastery-${student.id}-${concept.id}`,
          userId: student.id,
          conceptId: concept.id,
          tenantId,
          masteryScore,
          confidenceInterval: 4.2,
          trend: masteryScore < 40 ? MasteryTrend.DOWN : masteryScore < 62 ? MasteryTrend.STABLE : MasteryTrend.UP,
          evidenceCount: 5 + (studentIndex % 4),
          recentAccuracy: Number(((masteryScore / 100) * 0.92).toFixed(2)),
          averageResponseTimeSec: 140 + ((studentIndex + conceptIndex) % 6) * 18,
          hintUsageRate: Number((0.18 + ((studentIndex + conceptIndex) % 5) * 0.07).toFixed(2)),
          confidenceGap: isVeryWeak ? -0.22 : isWeak ? -0.08 : 0.05,
          lastAttemptAt: recentDate(studentIndex % 5, 14),
          updatedBy: masteryScore < 50 ? MasteryUpdateSource.HYBRID : MasteryUpdateSource.RULE_BASED,
        },
      });

      const errorCode = [
        ErrorCode.CALC,
        ErrorCode.CON,
        ErrorCode.NOTATION,
        ErrorCode.MISSING_THEOREM,
        ErrorCode.MISINTERPRETATION,
        ErrorCode.QUESTION_COPY,
      ][(studentIndex + conceptIndex) % 6];
      await prisma.errorPatternProfile.upsert({
        where: {
          userId_conceptId_errorCode: {
            userId: student.id,
            conceptId: concept.id,
            errorCode,
          },
        },
        update: {
          tenantId,
          frequency: 2 + ((studentIndex + conceptIndex) % 5),
          recentFrequency: 1 + ((studentIndex + conceptIndex) % 3),
          severity: masteryScore < 35 ? 'high' : masteryScore < 55 ? 'medium' : 'low',
          firstDetectedAt: recentDate(18, 10),
          lastDetectedAt: recentDate(studentIndex % 4, 12),
          llmSummary: `${student.name} needs closer checking on ${concept.name} because ${errorCode.toLowerCase().replace(/_/g, ' ')} keeps resurfacing.`,
          evidenceAttemptIds: [
            `demo-attempt-${student.id}-${classSeed.id}-1`,
            `demo-attempt-${student.id}-${classSeed.id}-2`,
          ],
        },
        create: {
          id: `demo-error-profile-${student.id}-${concept.id}-${errorCode}`,
          userId: student.id,
          conceptId: concept.id,
          tenantId,
          errorCode,
          frequency: 2 + ((studentIndex + conceptIndex) % 5),
          recentFrequency: 1 + ((studentIndex + conceptIndex) % 3),
          severity: masteryScore < 35 ? 'high' : masteryScore < 55 ? 'medium' : 'low',
          firstDetectedAt: recentDate(18, 10),
          lastDetectedAt: recentDate(studentIndex % 4, 12),
          llmSummary: `${student.name} needs closer checking on ${concept.name} because ${errorCode.toLowerCase().replace(/_/g, ' ')} keeps resurfacing.`,
          evidenceAttemptIds: [
            `demo-attempt-${student.id}-${classSeed.id}-1`,
            `demo-attempt-${student.id}-${classSeed.id}-2`,
          ],
        },
      });
    }

    for (const [attemptIndex, problemId] of problemIds.entries()) {
      const concept = concepts[attemptIndex % concepts.length];
      const incorrect = (studentIndex + attemptIndex) % 3 !== 0;
      const errorCodes = incorrect
        ? [
            [ErrorCode.CALC, ErrorCode.NOTATION],
            [ErrorCode.MISSING_THEOREM, ErrorCode.MISINTERPRETATION],
            [ErrorCode.CON, ErrorCode.QUESTION_COPY],
          ][(studentIndex + attemptIndex) % 3]
        : [ErrorCode.CALC];

      await prisma.attempt.upsert({
        where: { id: `demo-attempt-${student.id}-${classSeed.id}-${attemptIndex + 1}` },
        update: {
          userId: student.id,
          problemId,
          tenantId,
          context: SessionContext.PRACTICE,
          answer: incorrect ? 'Needs revision' : 'Correct solution',
          isCorrect: !incorrect,
          durationSec: 120 + ((studentIndex + attemptIndex) % 6) * 32,
          responseTimeMs: 120000 + ((studentIndex + attemptIndex) % 6) * 18000,
          confidence: 55 + ((studentIndex + attemptIndex) % 4) * 10,
          selfConfidenceScore: 2 + ((studentIndex + attemptIndex) % 3),
          hintUsed: incorrect,
          hintCount: incorrect ? 1 : 0,
          stepByStepInput: {
            concept: concept.name,
            working: `Demo working for ${classSeed.topic} by ${student.name}.`,
          },
          errorCodes,
          deviceType: 'web',
          timeOfDay: 16,
          createdAt: recentDate(attemptIndex + 1, 16),
        },
        create: {
          id: `demo-attempt-${student.id}-${classSeed.id}-${attemptIndex + 1}`,
          userId: student.id,
          problemId,
          tenantId,
          context: SessionContext.PRACTICE,
          answer: incorrect ? 'Needs revision' : 'Correct solution',
          isCorrect: !incorrect,
          durationSec: 120 + ((studentIndex + attemptIndex) % 6) * 32,
          responseTimeMs: 120000 + ((studentIndex + attemptIndex) % 6) * 18000,
          confidence: 55 + ((studentIndex + attemptIndex) % 4) * 10,
          selfConfidenceScore: 2 + ((studentIndex + attemptIndex) % 3),
          hintUsed: incorrect,
          hintCount: incorrect ? 1 : 0,
          stepByStepInput: {
            concept: concept.name,
            working: `Demo working for ${classSeed.topic} by ${student.name}.`,
          },
          errorCodes,
          deviceType: 'web',
          timeOfDay: 16,
          createdAt: recentDate(attemptIndex + 1, 16),
        },
      });
    }
  }
}

async function main() {
  const teacherPasswordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const studentPasswordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  await ensureTenant();
  await ensureUnit();

  for (const teacherSeed of teacherSeeds) {
    const teacher = await ensureTeacher(teacherSeed.id, teacherSeed.name, teacherSeed.email, teacherPasswordHash);
    const classCounts: Array<{ name: string; students: number }> = [];

    for (const classSeed of teacherSeed.classes) {
      await ensureGlobalKnowledge(classSeed);
      const concepts = await ensureConceptsAndProblems(classSeed);
      const students = [];
      for (let index = 0; index < 40; index += 1) {
        students.push(await ensureStudent(classSeed, index, studentPasswordHash));
      }
      const classRoomId = teacherClassId(teacherSeed.id, classSeed.id);
      await seedClassArtifacts(teacher.id, classSeed, classRoomId, concepts, students);
      classCounts.push({ name: classSeed.name, students: students.length });
    }

    console.log(`\nTeacher ready: ${teacherSeed.name} <${teacherSeed.email}>`);
    console.log(`Password: ${DEMO_PASSWORD}`);
    console.log(`Classes: ${classCounts.length}`);
    for (const row of classCounts) {
      console.log(`  - ${row.name}: ${row.students} students`);
    }
  }

  console.log('\nTeacher demo seed complete.');
}

main()
  .catch((error) => {
    console.error('Teacher demo seed failed');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
