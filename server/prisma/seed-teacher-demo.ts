import bcrypt from 'bcrypt';
import {
  AnswerCopyKind,
  AssignmentKind,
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
  Prisma,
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
  progress: number;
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
      { id: 'relations-functions', name: 'Class 12A', code: 'VED-12RF', topic: 'Relations and Functions', chapter: 'Relations and Functions', progress: 26 },
      { id: 'inverse-trigonometry', name: 'Class 12B', code: 'VED-12IT', topic: 'Inverse Trigonometric Functions', chapter: 'Inverse Trigonometric Functions', progress: 34 },
      { id: 'matrices', name: 'Class 12C', code: 'VED-12MT', topic: 'Matrices', chapter: 'Matrices', progress: 41 },
      { id: 'determinants', name: 'Class 12D', code: 'VED-12DT', topic: 'Determinants', chapter: 'Determinants', progress: 49 },
      { id: 'continuity-differentiability', name: 'Class 12E', code: 'VED-12CD', topic: 'Continuity and Differentiability', chapter: 'Continuity and Differentiability', progress: 58 },
      { id: 'applications-derivatives', name: 'Class 12F', code: 'VED-12AD', topic: 'Applications of Derivatives', chapter: 'Applications of Derivatives', progress: 66 },
    ],
  },
  {
    id: 'demo-teacher-raghav-menon',
    name: 'Raghav Menon',
    email: 'raghav.teacher@vedora.demo',
    classes: [
      { id: 'integrals', name: 'Class 12A', code: 'VED-12IG', topic: 'Integrals', chapter: 'Integrals', progress: 63 },
      { id: 'applications-integrals', name: 'Class 12B', code: 'VED-12AI', topic: 'Applications of Integrals', chapter: 'Applications of Integrals', progress: 68 },
      { id: 'differential-equations', name: 'Class 12C', code: 'VED-12DE', topic: 'Differential Equations', chapter: 'Differential Equations', progress: 72 },
      { id: 'vector-algebra', name: 'Class 12D', code: 'VED-12VA', topic: 'Vector Algebra', chapter: 'Vector Algebra', progress: 77 },
      { id: 'three-dimensional-geometry', name: 'Class 12E', code: 'VED-123D', topic: 'Three Dimensional Geometry', chapter: 'Three Dimensional Geometry', progress: 81 },
      { id: 'probability', name: 'Class 12F', code: 'VED-12PB', topic: 'Probability', chapter: 'Probability', progress: 86 },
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
    { id: `demo-concept-${base}-core`, code: `${base}_core`, name: `${topic} Core` },
    { id: `demo-concept-${base}-application`, code: `${base}_application`, name: `${topic} Application` },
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

function worksheetDraftId(classId: string, index: number) {
  return `demo-worksheet-${classId}-${index + 1}`;
}

function lessonPlanDraftId(classId: string) {
  return `demo-lesson-plan-${classId}`;
}

function assignmentId(classId: string, index: number) {
  return `demo-assignment-${classId}-${index + 1}`;
}

function submissionId(assignmentIdValue: string, studentIdValue: string) {
  return `demo-submission-${assignmentIdValue}-${studentIdValue}`;
}

function answerCopyId(assignmentIdValue: string, studentIdValue: string) {
  return `demo-copy-${assignmentIdValue}-${studentIdValue}`;
}

function attemptId(studentIdValue: string, classId: string, index: number) {
  return `demo-attempt-${studentIdValue}-${classId}-${index + 1}`;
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

async function seedClassArtifacts(
  teacherId: string,
  classSeed: DemoClassSeed,
  classRoomId: string,
  concepts: Array<{ id: string; name: string }>,
  students: Array<{ id: string; name: string; email: string | null }>,
) {
  const section = titleCaseSectionLabel(
    teacherSeeds.flatMap((teacher) => teacher.classes).findIndex((entry) => entry.id === classSeed.id) % 6,
  );
  const classStudentIds = students.map((student) => student.id);
  const conceptIds = concepts.map((concept) => concept.id);
  const problemIds = [`demo-problem-${classSeed.id}-1`, `demo-problem-${classSeed.id}-2`];
  const worksheetDraftIds = [worksheetDraftId(classSeed.id, 0), worksheetDraftId(classSeed.id, 1)];
  const lessonPlanIdValue = lessonPlanDraftId(classSeed.id);

  const announcementRows: Prisma.ClassAnnouncementCreateManyInput[] = Array.from({ length: 3 }, (_, announcementIndex) => ({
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
    expiresAt: null,
  }));

  const classKnowledgeRows: Prisma.ClassKnowledgeItemCreateManyInput[] = [
    {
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
      fileUrl: null,
      fileName: null,
      mimeType: null,
      textContent: `Use this note to emphasise theorem statements, notation discipline, and interpretation checks for ${classSeed.topic}.`,
      metadata: { seeded: true, type: 'teacher-note' },
    },
    {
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
      textContent: null,
      metadata: { seeded: true, type: 'teacher-pdf' },
    },
  ];

  const worksheetDraftRows: Prisma.WorksheetDraftCreateManyInput[] = Array.from({ length: 2 }, (_, worksheetIndex) => ({
    id: worksheetDraftIds[worksheetIndex],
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
  }));

  const worksheetQuestionRows: Prisma.WorksheetQuestionCreateManyInput[] = worksheetDraftIds.flatMap((currentWorksheetDraftId, worksheetIndex) =>
    Array.from({ length: 3 }, (_, questionIndex) => ({
      id: `${currentWorksheetDraftId}-question-${questionIndex + 1}`,
      worksheetDraftId: currentWorksheetDraftId,
      position: questionIndex,
      kind: questionIndex === 2 ? WorksheetQuestionKind.LONG_ANSWER : WorksheetQuestionKind.SHORT_ANSWER,
      questionRef: `Q${questionIndex + 1}`,
      prompt: `${classSeed.topic}: answer editable prompt ${questionIndex + 1}.`,
      answer: null,
      marks: questionIndex === 2 ? 5 : 3,
      options: Prisma.JsonNull,
      solution: Prisma.JsonNull,
      sourceLabel: `${classSeed.chapter} · ${worksheetIndex === 0 ? 'NCERT' : 'Upload'}`,
      metadata: { seeded: true, worksheetIndex, questionIndex },
    })),
  );

  const lessonPlanRow: Prisma.LessonPlanDraftCreateManyInput = {
    id: lessonPlanIdValue,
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
  };

  const lessonPlanBlockRows: Prisma.LessonPlanBlockCreateManyInput[] = [
    { kind: LessonPlanBlockKind.OBJECTIVE, title: 'Objective', body: `Students identify the key step in ${classSeed.topic}.`, durationMin: 5 },
    { kind: LessonPlanBlockKind.WARMUP, title: 'Warm-up', body: `Recall the last ${classSeed.topic} pattern and common slips.`, durationMin: 8 },
    { kind: LessonPlanBlockKind.EXPLAIN, title: 'Explain', body: `Model one complete ${classSeed.topic} solution with theorem statement.`, durationMin: 14 },
    { kind: LessonPlanBlockKind.GUIDED_PRACTICE, title: 'Guided practice', body: `Work through two graded prompts in pairs.`, durationMin: 12 },
    { kind: LessonPlanBlockKind.HOMEWORK, title: 'Homework', body: `Publish the ready worksheet as homework.`, durationMin: 5 },
  ].map((block, blockIndex) => ({
    id: `${lessonPlanIdValue}-block-${blockIndex + 1}`,
    lessonPlanDraftId: lessonPlanIdValue,
    position: blockIndex,
    kind: block.kind,
    title: block.title,
    body: block.body,
    durationMin: block.durationMin,
    metadata: { seeded: true, blockIndex },
  }));

  const assignmentRows: Prisma.ClassAssignmentCreateManyInput[] = Array.from({ length: 4 }, (_, assignmentIndex) => {
    const status = assignmentStatusForIndex(assignmentIndex);
    const totalMarks = assignmentIndex === 0 ? 15 : assignmentIndex === 3 ? 20 : 25;
    return {
      id: assignmentId(classSeed.id, assignmentIndex),
      tenantId,
      classId: classRoomId,
      createdById: teacherId,
      worksheetDraftId: assignmentIndex === 1 ? worksheetDraftIds[0] : null,
      title: assignmentTitle(classSeed.topic, assignmentIndex),
      instructions: `Complete the ${classSeed.topic} set with clear notation and theorem references.`,
      kind: assignmentIndex === 3 ? AssignmentKind.PDF : AssignmentKind.TEXT,
      status,
      fileUrl: assignmentIndex === 3 ? `https://vedora.demo/assets/${slug(classSeed.id)}-review.pdf` : null,
      fileName: assignmentIndex === 3 ? `${slug(classSeed.id)}-review.pdf` : null,
      mimeType: assignmentIndex === 3 ? 'application/pdf' : null,
      totalMarks,
      dueAt: status === AssignmentStatus.DRAFT ? null : recentDate(-(assignmentIndex + 1), 17),
      publishedAt: status === AssignmentStatus.PUBLISHED || status === AssignmentStatus.CLOSED ? recentDate(assignmentIndex + 2, 8) : null,
      closedAt: status === AssignmentStatus.CLOSED ? recentDate(1, 18) : null,
    };
  });

  const assignmentSubmissionRows: Prisma.AssignmentSubmissionCreateManyInput[] = assignmentRows.flatMap((assignmentRow, assignmentIndex) => {
    if (assignmentRow.status === AssignmentStatus.DRAFT) {
      return [];
    }
    const currentAssignmentId = assignmentId(classSeed.id, assignmentIndex);
    const currentTotalMarks = assignmentIndex === 0 ? 15 : assignmentIndex === 3 ? 20 : 25;
    return students.map((student, studentIndex) => {
      const submissionMode = assignmentIndex === 1
        ? studentIndex < 18 ? AssignmentSubmissionStatus.GRADED : studentIndex < 28 ? AssignmentSubmissionStatus.SUBMITTED : AssignmentSubmissionStatus.NOT_STARTED
        : assignmentIndex === 2
          ? studentIndex < 24 ? AssignmentSubmissionStatus.GRADED : studentIndex < 34 ? AssignmentSubmissionStatus.SUBMITTED : AssignmentSubmissionStatus.NOT_STARTED
          : studentIndex < 34 ? AssignmentSubmissionStatus.GRADED : AssignmentSubmissionStatus.SUBMITTED;
      const marksScored = submissionMode === AssignmentSubmissionStatus.NOT_STARTED
        ? null
        : Math.max(6, currentTotalMarks - ((studentIndex + assignmentIndex) % 7) * 2);
      return {
        id: submissionId(currentAssignmentId, student.id),
        assignmentId: currentAssignmentId,
        studentId: student.id,
        status: submissionMode,
        answerText: submissionMode === AssignmentSubmissionStatus.NOT_STARTED ? null : `${student.name} submitted ${classSeed.topic} working.`,
        marksScored,
        maxMarks: currentTotalMarks,
        gradedById: submissionMode === AssignmentSubmissionStatus.GRADED ? teacherId : null,
        teacherNote: submissionMode === AssignmentSubmissionStatus.NOT_STARTED ? null : `Focus on theorem statements in ${classSeed.topic}.`,
        submittedAt: submissionMode === AssignmentSubmissionStatus.NOT_STARTED ? null : recentDate((studentIndex % 5) + assignmentIndex, 15),
        gradedAt: submissionMode === AssignmentSubmissionStatus.GRADED ? recentDate(studentIndex % 3, 19) : null,
      };
    });
  });

  const answerCopyRows: Prisma.StudentAnswerCopyCreateManyInput[] = assignmentRows.flatMap((assignmentRow, assignmentIndex) => {
    if (assignmentRow.status === AssignmentStatus.DRAFT) {
      return [];
    }
    const currentAssignmentId = assignmentId(classSeed.id, assignmentIndex);
    return students.flatMap((student, studentIndex) => {
      const submissionMode = assignmentIndex === 1
        ? studentIndex < 18 ? AssignmentSubmissionStatus.GRADED : studentIndex < 28 ? AssignmentSubmissionStatus.SUBMITTED : AssignmentSubmissionStatus.NOT_STARTED
        : assignmentIndex === 2
          ? studentIndex < 24 ? AssignmentSubmissionStatus.GRADED : studentIndex < 34 ? AssignmentSubmissionStatus.SUBMITTED : AssignmentSubmissionStatus.NOT_STARTED
          : studentIndex < 34 ? AssignmentSubmissionStatus.GRADED : AssignmentSubmissionStatus.SUBMITTED;
      if (submissionMode === AssignmentSubmissionStatus.NOT_STARTED || studentIndex >= 12) {
        return [];
      }
      return [{
        id: answerCopyId(currentAssignmentId, student.id),
        submissionId: submissionId(currentAssignmentId, student.id),
        attemptId: null,
        uploadedById: student.id,
        kind: AnswerCopyKind.PDF,
        blobKey: `answer-copies/${currentAssignmentId}/${student.id}.pdf`,
        fileUrl: `https://vedora.demo/answer-copies/${currentAssignmentId}/${student.id}.pdf`,
        fileName: `${slug(student.name)}-${slug(classSeed.id)}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: 248000 + (studentIndex * 3200),
        textContent: `${student.name} handwritten copy for ${classSeed.topic}.`,
        ocrText: `OCR summary for ${student.name} on ${classSeed.topic}.`,
        pageCount: 2,
        metadata: { seeded: true, source: 'submission' },
      }];
    });
  });

  const masteryRows: Prisma.MasteryTrajectoryCreateManyInput[] = students.flatMap((student, studentIndex) =>
    concepts.map((concept, conceptIndex) => {
      const masteryScore = 24 + ((studentIndex * 9 + conceptIndex * 7) % 58);
      const isVeryWeak = masteryScore < 35;
      const isWeak = masteryScore < 60;
      return {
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
      };
    }),
  );

  const errorRows: Prisma.ErrorPatternProfileCreateManyInput[] = students.flatMap((student, studentIndex) =>
    concepts.map((concept, conceptIndex) => {
      const masteryScore = 24 + ((studentIndex * 9 + conceptIndex * 7) % 58);
      const errorCode = [
        ErrorCode.CALC,
        ErrorCode.CON,
        ErrorCode.NOTATION,
        ErrorCode.MISSING_THEOREM,
        ErrorCode.MISINTERPRETATION,
        ErrorCode.QUESTION_COPY,
      ][(studentIndex + conceptIndex) % 6];
      return {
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
        evidenceAttemptIds: [attemptId(student.id, classSeed.id, 0), attemptId(student.id, classSeed.id, 1)] as string[],
      };
    }),
  );

  const attemptRows: Prisma.AttemptCreateManyInput[] = students.flatMap((student, studentIndex) =>
    problemIds.map((problemId, attemptIndex) => {
      const concept = concepts[attemptIndex % concepts.length];
      const incorrect = (studentIndex + attemptIndex) % 3 !== 0;
      const errorCodes = incorrect
        ? [
            [ErrorCode.CALC, ErrorCode.NOTATION],
            [ErrorCode.MISSING_THEOREM, ErrorCode.MISINTERPRETATION],
            [ErrorCode.CON, ErrorCode.QUESTION_COPY],
          ][(studentIndex + attemptIndex) % 3]
        : [ErrorCode.CALC];
      return {
        id: attemptId(student.id, classSeed.id, attemptIndex),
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
      };
    }),
  );
  const attemptIds = attemptRows.map((row) => row.id).filter((value): value is string => typeof value === 'string');

  const enrollmentRows: Prisma.ClassEnrollmentCreateManyInput[] = students.map((student) => ({
    id: `demo-enrollment-${classRoomId}-${student.id}`,
    classId: classRoomId,
    studentId: student.id,
    status: ClassEnrollmentStatus.ACTIVE,
    joinedAt: recentDate(21, 10),
    archivedAt: null,
  }));

  await prisma.teacherClass.upsert({
    where: { id: classRoomId },
    update: {
      tenantId,
      teacherId,
      name: classSeed.name,
      subject: 'math',
      gradeLevel: GradeLevel.CLASS_12,
      section,
      currentChapter: classSeed.chapter,
      currentTopic: classSeed.topic,
      syllabusProgress: classSeed.progress,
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
      section,
      currentChapter: classSeed.chapter,
      currentTopic: classSeed.topic,
      syllabusProgress: classSeed.progress,
      description: `${classSeed.topic} live demo class in Vedora.`,
      joinCode: classSeed.code,
      joinCodeEnabled: true,
    },
  });

  await prisma.$transaction([
    prisma.classAssignment.deleteMany({ where: { classId: classRoomId } }),
    prisma.worksheetDraft.deleteMany({ where: { classId: classRoomId } }),
    prisma.lessonPlanDraft.deleteMany({ where: { classId: classRoomId } }),
    prisma.classKnowledgeItem.deleteMany({ where: { classId: classRoomId } }),
    prisma.classAnnouncement.deleteMany({ where: { classId: classRoomId } }),
    prisma.classEnrollment.deleteMany({ where: { classId: classRoomId } }),
    prisma.errorPatternProfile.deleteMany({ where: { userId: { in: classStudentIds }, conceptId: { in: conceptIds } } }),
    prisma.masteryTrajectory.deleteMany({ where: { userId: { in: classStudentIds }, conceptId: { in: conceptIds } } }),
    prisma.attempt.deleteMany({ where: { id: { in: attemptIds } } }),
  ]);

  await prisma.classEnrollment.createMany({ data: enrollmentRows, skipDuplicates: true });
  await prisma.classAnnouncement.createMany({ data: announcementRows, skipDuplicates: true });
  await prisma.classKnowledgeItem.createMany({ data: classKnowledgeRows, skipDuplicates: true });
  await prisma.worksheetDraft.createMany({ data: worksheetDraftRows, skipDuplicates: true });
  await prisma.worksheetQuestion.createMany({ data: worksheetQuestionRows, skipDuplicates: true });
  await prisma.lessonPlanDraft.createMany({ data: [lessonPlanRow], skipDuplicates: true });
  await prisma.lessonPlanBlock.createMany({ data: lessonPlanBlockRows, skipDuplicates: true });
  await prisma.classAssignment.createMany({ data: assignmentRows, skipDuplicates: true });
  if (assignmentSubmissionRows.length > 0) {
    await prisma.assignmentSubmission.createMany({ data: assignmentSubmissionRows, skipDuplicates: true });
  }
  if (answerCopyRows.length > 0) {
    await prisma.studentAnswerCopy.createMany({ data: answerCopyRows, skipDuplicates: true });
  }
  await prisma.masteryTrajectory.createMany({ data: masteryRows, skipDuplicates: true });
  await prisma.errorPatternProfile.createMany({ data: errorRows, skipDuplicates: true });
  await prisma.attempt.createMany({ data: attemptRows, skipDuplicates: true });

  const weeklyReportRows = students.slice(0, 8).map((student, studentIndex) => ({
    id: `demo-weekly-${classRoomId}-${student.id}`,
    userId: student.id,
    isoWeek: '2026-W24',
    weekStart: recentDate(7, 0),
    weekEnd: recentDate(1, 0),
    totalHours: 2.5 + studentIndex * 0.3,
    problemsSolved: 12 + studentIndex * 2,
    accuracyPct: 55 + (studentIndex % 6) * 5,
    aiScore: 6 + (studentIndex % 4),
    mentorMessage: `${student.name} is building consistency in ${classSeed.topic}.`,
    tenantId,
    teacherSummary:
      studentIndex < 3
        ? `${student.name} needs support on ${classSeed.topic}. Assignment scores are below class average and recurring calculation errors appear in recent work. Consider a short reteach session this week.`
        : `${student.name} is progressing steadily in ${classSeed.topic} with room to strengthen weaker concepts.`,
    topImprovedConcepts: concepts.slice(0, 1).map((c) => c.id),
    weakConcepts: concepts.slice(1, 3).map((c) => c.id),
    totalSessions: 2 + (studentIndex % 3),
    totalAttempts: 8 + studentIndex,
    averageStudyDurationSec: 900 + studentIndex * 60,
    recommendedNextGoals: [`Review ${classSeed.topic} fundamentals`, 'Complete pending assignments'],
  }));

  await prisma.weeklyReport.deleteMany({ where: { userId: { in: classStudentIds }, isoWeek: '2026-W24' } });
  await prisma.weeklyReport.createMany({ data: weeklyReportRows, skipDuplicates: true });
}

async function main() {
  const teacherPasswordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const studentPasswordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  await ensureTenant();
  await ensureUnit();

  for (const teacherSeed of teacherSeeds) {
    console.log(`Preparing teacher ${teacherSeed.name}...`);
    const teacher = await ensureTeacher(teacherSeed.id, teacherSeed.name, teacherSeed.email, teacherPasswordHash);
    const classCounts: Array<{ name: string; students: number }> = [];

    for (const classSeed of teacherSeed.classes) {
      console.log(`  Seeding ${classSeed.name}...`);
      await ensureGlobalKnowledge(classSeed);
      const concepts = await ensureConceptsAndProblems(classSeed);
      const students = [];
      for (let index = 0; index < 40; index += 1) {
        students.push(await ensureStudent(classSeed, index, studentPasswordHash));
      }
      const classRoomId = teacherClassId(teacherSeed.id, classSeed.id);
      await seedClassArtifacts(teacher.id, classSeed, classRoomId, concepts, students);
      classCounts.push({ name: classSeed.name, students: students.length });
      console.log(`  Done ${classSeed.name}`);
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
