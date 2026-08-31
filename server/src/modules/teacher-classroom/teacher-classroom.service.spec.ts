import { ForbiddenException } from '@nestjs/common';
import { TeacherClassroomService } from './teacher-classroom.service';

const kbRepo = { isEnabled: () => false } as any;
const kbQuickCanonical = {
  fetchCanonicalChaptersForQuickGenerate: jest.fn().mockResolvedValue([]),
  expandCanonicalChapterSelections: jest.fn().mockResolvedValue([]),
} as any;
const quickPlanner = { planQuickWorksheet: jest.fn() } as any;
const worksheetPdf = { buildWorksheetPdf: jest.fn() } as any;
const worksheetExtract = {
  extractQuestionsFromUpload: jest.fn().mockResolvedValue({
    questions: [],
    setup: { questions: [], questionPaperOcr: { text: '' } },
  }),
  extractQuestionsFromUploads: jest.fn().mockResolvedValue({
    questions: [
      {
        id: 'q1',
        body: 'Solve $x^2=1$',
        questionType: 'short_answer',
        originalQuestionNumber: '1',
        questionNumber: '1',
      },
    ],
    setup: { questions: [], questionPaperOcr: { text: '' } },
  }),
  streamExtractFromCorrectorFiles: jest.fn(),
  assertCorrectorHealthy: jest.fn().mockResolvedValue(undefined),
  mapCorrectorSetupToExtractedQuestions: jest.fn().mockReturnValue([]),
} as any;
const worksheetAiEdit = { suggestEdit: jest.fn() } as any;

describe('TeacherClassroomService', () => {
  it('rejects a teacher accessing a class they do not own', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'teacher-1', role: 'TEACHER', tenantId: 'tenant-1', name: 'Teacher' }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({ id: 'class-1', teacherId: 'teacher-2', tenantId: 'tenant-1' }),
      },
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );

    await expect(service.getAccessibleClass('teacher-1', 'class-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getAccessibleClass('teacher-1', 'class-1')).rejects.toMatchObject({
      message: 'This class was assigned to another teacher',
    });
  });

  it('allows the assigned teacher to access the class after reassignment', async () => {
    const classRoom = { id: 'class-1', teacherId: 'teacher-2', tenantId: 'tenant-1' };
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'teacher-2', role: 'TEACHER', tenantId: 'tenant-1', name: 'Teacher 2' }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue(classRoom),
      },
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );

    await expect(service.getAccessibleClass('teacher-2', 'class-1')).resolves.toEqual(classRoom);
  });

  it('returns the teacher student analytics shape', async () => {
    const now = new Date('2026-06-20T10:00:00.000Z');
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'teacher-1', role: 'TEACHER', tenantId: 'tenant-1', name: 'Teacher' }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'student-1',
          name: 'Asha',
          email: 'asha@example.com',
          gradeLevel: 'CLASS_10',
        }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({ id: 'class-1', teacherId: 'teacher-1', tenantId: 'tenant-1' }),
      },
      classEnrollment: {
        findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }),
      },
      assignmentSubmission: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'submission-1',
            status: 'GRADED',
            gradingStatus: 'COMPLETED',
            submittedAt: now,
            gradedAt: now,
            releasedToStudentAt: null,
            marksScored: 8,
            maxMarks: 10,
            gradingSummary: {
              studentName: 'Asha',
              assignmentTitle: 'Linear Equations',
              scoreEarned: 8,
              scorePossible: 10,
              scorePercent: 80,
              letterBand: 'B',
              submittedAt: now.toISOString(),
              gradedAt: now.toISOString(),
              verdict: 'Strong performance with manageable gaps.',
              attempt: { attempted: 5, totalQuestions: 5, fullCount: 3, partialCount: 1, zeroCount: 1, blankCount: 0 },
              strength: 'Accurate algebra steps',
              priorityGap: 'Word problems: minor slips',
              weakConcepts: [{ area: 'Word problems', severity: 'minor' }],
              lostMarks: [],
              nextStep: 'Review Q4 in class',
              flags: [],
              reviewStatus: 'PENDING',
              autoRelease: false,
            },
            studentReport: { scoreEarned: 8, scorePossible: 10 },
            assignment: { id: 'assignment-1', title: 'Linear Equations', dueAt: now, status: 'PUBLISHED' },
            answerCopies: [{ id: 'copy-1', kind: 'PDF', fileUrl: '/copy.pdf', fileName: 'copy.pdf', mimeType: 'application/pdf' }],
          },
        ]),
      },
      attempt: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'attempt-1',
            problemId: 'problem-1',
            isCorrect: false,
            durationSec: 90,
            errorCodes: ['ALG'],
            stepByStepInput: { steps: [] },
            createdAt: now,
            problem: { id: 'problem-1', source: 'NCERT Q1' },
          },
        ]),
      },
      masteryTrajectory: {
        findMany: jest.fn().mockResolvedValue([
          {
            conceptId: 'concept-1',
            masteryScore: 32,
            trend: 'DOWN',
            evidenceCount: 4,
            concept: { id: 'concept-1', code: 'linear_equations', name: 'Linear equations' },
          },
          {
            conceptId: 'concept-2',
            masteryScore: 52,
            trend: 'STABLE',
            evidenceCount: 6,
            concept: { id: 'concept-2', code: 'polynomials', name: 'Polynomials' },
          },
        ]),
      },
      errorPatternProfile: {
        findMany: jest.fn().mockResolvedValue([
          {
            errorCode: 'ALG',
            frequency: 5,
            recentFrequency: 2,
            severity: 'medium',
            llmSummary: 'Misses transposition steps.',
            concept: { id: 'concept-1', code: 'linear_equations', name: 'Linear equations' },
          },
        ]),
      },
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );

    const result = await service.getStudentAnalytics('teacher-1', 'class-1', 'student-1');

    expect(result.student.email).toBe('asha@example.com');
    expect(result.assignments[0].answerCopies[0].fileName).toBe('copy.pdf');
    expect(result.assignments[0].gradingSummary?.scoreEarned).toBe(8);
    expect(result.assignments[0].hasFullReport).toBe(true);
    expect(result.masteryAttempts[0].source).toBe('NCERT Q1');
    expect(result.veryWeakConcepts).toHaveLength(1);
    expect(result.weakConcepts).toHaveLength(1);
    expect(result.errorPatternProfile[0].concept.code).toBe('linear_equations');
  });

  it('publishes worksheet homework immediately and seeds submissions', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const create = jest.fn().mockResolvedValue({ id: 'assignment-1', totalMarks: 5 });
    const updateWorksheet = jest.fn().mockResolvedValue({ id: 'worksheet-1' });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'teacher-1', role: 'TEACHER', tenantId: 'tenant-1', name: 'Teacher' }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({ id: 'class-1', teacherId: 'teacher-1', tenantId: 'tenant-1', subject: 'Mathematics' }),
      },
      worksheetDraft: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'worksheet-1',
          title: 'Fractions practice',
          metadata: null,
          questions: [{ id: 'question-1', position: 0, kind: 'FREE_RESPONSE', questionRef: '1', prompt: 'Q1', answer: '2/3', marks: 5, sourceLabel: 'NCERT', metadata: null }],
          publishedAssignments: [],
        }),
      },
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([{ studentId: 'student-1' }]),
      },
      $transaction: jest.fn().mockImplementation((callback) => callback({
        worksheetQuestion: {
          update: jest.fn().mockResolvedValue({}),
        },
        classAssignment: {
          findFirst: jest.fn().mockResolvedValue(null),
          create,
        },
        assignmentSubmission: {
          createMany,
        },
        worksheetDraft: {
          update: updateWorksheet,
        },
        worksheetQuestionUsage: {
          findMany: jest.fn().mockResolvedValue([]),
          createMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      })),
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );

    await service.createAssignmentFromWorksheet('teacher-1', 'class-1', 'worksheet-1');

    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        worksheetDraftId: 'worksheet-1',
        status: 'PUBLISHED',
        publishedAt: expect.any(Date),
      }),
    }));
    expect(createMany).toHaveBeenCalledWith({
      data: [{
        assignmentId: 'assignment-1',
        studentId: 'student-1',
        status: 'NOT_STARTED',
        maxMarks: 5,
      }],
      skipDuplicates: true,
    });
    expect(updateWorksheet).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'worksheet-1' },
      data: expect.objectContaining({ status: 'PUBLISHED' }),
    }));
  });

  it('reuses existing worksheet homework instead of duplicating it', async () => {
    const updateAssignment = jest.fn().mockResolvedValue({ id: 'assignment-1', totalMarks: 5, publishedAt: new Date('2026-07-04T10:00:00.000Z') });
    const createAssignment = jest.fn();
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'teacher-1', role: 'TEACHER', tenantId: 'tenant-1', name: 'Teacher' }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({ id: 'class-1', teacherId: 'teacher-1', tenantId: 'tenant-1', subject: 'Mathematics' }),
      },
      worksheetDraft: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'worksheet-1',
          title: 'Fractions practice',
          metadata: null,
          questions: [{ id: 'question-1', position: 0, kind: 'FREE_RESPONSE', questionRef: '1', prompt: 'Q1', answer: '2/3', marks: 5, sourceLabel: 'NCERT', metadata: null }],
          publishedAssignments: [{ id: 'assignment-1', title: 'Fractions practice', status: 'DRAFT', dueAt: null, publishedAt: null }],
        }),
      },
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn().mockImplementation((callback) => callback({
        worksheetQuestion: {
          update: jest.fn().mockResolvedValue({}),
        },
        classAssignment: {
          findFirst: jest.fn().mockResolvedValue({ id: 'assignment-1', publishedAt: null }),
          create: createAssignment,
          update: updateAssignment,
        },
        assignmentSubmission: {
          createMany: jest.fn(),
        },
        worksheetDraft: {
          update: jest.fn().mockResolvedValue({ id: 'worksheet-1' }),
        },
        worksheetQuestionUsage: {
          findMany: jest.fn().mockResolvedValue([]),
          createMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      })),
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );

    await service.createAssignmentFromWorksheet('teacher-1', 'class-1', 'worksheet-1');

    expect(updateAssignment).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'assignment-1' },
      data: expect.objectContaining({
        status: 'PUBLISHED',
        closedAt: null,
      }),
    }));
    expect(createAssignment).not.toHaveBeenCalled();
  });

  it('stores worksheet self uploads through the shared storage service', async () => {
    const save = jest.fn().mockResolvedValue({
      key: 'teacher-classroom/class-1/worksheets/teacher-1/upload.pdf',
      sizeBytes: 512,
      url: '/uploads/teacher-classroom/class-1/worksheets/teacher-1/upload.pdf',
    });
    const createWorksheet = jest.fn().mockResolvedValue({ id: 'worksheet-1' });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'teacher-1', role: 'TEACHER', tenantId: 'tenant-1', name: 'Teacher' }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({ id: 'class-1', teacherId: 'teacher-1', tenantId: 'tenant-1', subject: 'Mathematics', gradeLevel: 'CLASS_10', name: 'Class 10 A' }),
      },
      worksheetDraft: {
        create: createWorksheet,
      },
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
      undefined,
      { save } as any,
    );

    await service.uploadWorksheet(
      'teacher-1',
      'class-1',
      { title: 'Uploaded worksheet', sourceKind: 'TEACHER_UPLOAD' } as any,
      [
        {
          buffer: Buffer.from('pdf'),
          originalname: 'worksheet.pdf',
          mimetype: 'application/pdf',
        } as Express.Multer.File,
      ],
    );

    expect(save).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.stringMatching(/^teacher-classroom\/class-1\/worksheets\/teacher-1\//),
      { contentType: 'application/pdf' },
    );
    expect(createWorksheet).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        uploadedFileUrl: '/uploads/teacher-classroom/class-1/worksheets/teacher-1/upload.pdf',
        uploadedFileName: 'worksheet.pdf',
        metadata: expect.objectContaining({
          upload: expect.objectContaining({
            fileUrl: '/uploads/teacher-classroom/class-1/worksheets/teacher-1/upload.pdf',
            fileName: 'worksheet.pdf',
            mimeType: 'application/pdf',
          }),
        }),
      }),
    }));
  });

  it('strips NUL bytes from extracted prompts before saving a worksheet draft', async () => {
    worksheetExtract.extractQuestionsFromUploads.mockResolvedValueOnce({
      questions: [
        {
          id: 'q1',
          body: 'A charge of 2\u0000 C is placed in a field.',
          questionType: 'short_answer',
          originalQuestionNumber: '1',
          questionNumber: '1',
        },
      ],
      setup: { questions: [], questionPaperOcr: { text: 'OCR\u0000text' } },
    });
    const save = jest.fn().mockResolvedValue({
      key: 'teacher-classroom/class-1/worksheets/teacher-1/upload.pdf',
      sizeBytes: 512,
      url: '/uploads/teacher-classroom/class-1/worksheets/teacher-1/upload.pdf',
    });
    const createWorksheet = jest.fn().mockResolvedValue({ id: 'worksheet-1' });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'teacher-1', role: 'TEACHER', tenantId: 'tenant-1', name: 'Teacher' }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({ id: 'class-1', teacherId: 'teacher-1', tenantId: 'tenant-1', subject: 'physics', gradeLevel: 'CLASS_12', name: 'Class 12 A' }),
      },
      worksheetDraft: {
        create: createWorksheet,
      },
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
      undefined,
      { save } as any,
    );

    await service.uploadWorksheet(
      'teacher-1',
      'class-1',
      { title: 'Paper\u0000 1', sourceKind: 'TEACHER_UPLOAD' } as any,
      [
        {
          buffer: Buffer.from('pdf'),
          originalname: 'paper.pdf',
          mimetype: 'application/pdf',
        } as Express.Multer.File,
      ],
    );

    const createArg = createWorksheet.mock.calls[0][0];
    expect(JSON.stringify(createArg)).not.toContain('\u0000');
    expect(createArg.data.title).toBe('Paper 1');
    expect(createArg.data.questions.create[0].prompt).toBe('A charge of 2 C is placed in a field.');
  });

  it('does not create a placeholder draft when extract-stream errors', async () => {
    worksheetExtract.assertCorrectorHealthy.mockResolvedValue(undefined);
    worksheetExtract.streamExtractFromCorrectorFiles.mockImplementation(async function* () {
      yield `${JSON.stringify({ type: 'error', message: 'corrector exploded' })}\n`;
    });
    const createWorksheet = jest.fn();
    const save = jest.fn().mockResolvedValue({
      key: 'teacher-classroom/class-1/worksheets/teacher-1/upload.pdf',
      sizeBytes: 512,
      url: '/uploads/teacher-classroom/class-1/worksheets/teacher-1/upload.pdf',
    });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'teacher-1', role: 'TEACHER', tenantId: 'tenant-1', name: 'Teacher' }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({ id: 'class-1', teacherId: 'teacher-1', tenantId: 'tenant-1', subject: 'Mathematics', gradeLevel: 'CLASS_10', name: 'Class 10 A' }),
      },
      worksheetDraft: {
        create: createWorksheet,
      },
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
      undefined,
      { save } as any,
    );

    const events: Array<{ type?: string; message?: string }> = [];
    for await (const line of service.streamWorksheetUploadExtract(
      'teacher-1',
      'class-1',
      { title: 'Uploaded worksheet', sourceKind: 'TEACHER_UPLOAD' } as any,
      [
        {
          buffer: Buffer.from('pdf'),
          originalname: 'worksheet.pdf',
          mimetype: 'application/pdf',
        } as Express.Multer.File,
      ],
    )) {
      events.push(JSON.parse(line));
    }

    expect(createWorksheet).not.toHaveBeenCalled();
    expect(events.some((event) => event.type === 'error' && event.message === 'corrector exploded')).toBe(true);
  });

  it('fails extract-stream before saving when corrector health fails', async () => {
    worksheetExtract.assertCorrectorHealthy.mockRejectedValue(
      new Error('AI extract service is not running on port 8030. Start it with `docker compose up -d corrector`, then retry.'),
    );
    const save = jest.fn();
    const createWorksheet = jest.fn();
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'teacher-1', role: 'TEACHER', tenantId: 'tenant-1', name: 'Teacher' }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({ id: 'class-1', teacherId: 'teacher-1', tenantId: 'tenant-1', subject: 'Mathematics', gradeLevel: 'CLASS_10', name: 'Class 10 A' }),
      },
      worksheetDraft: {
        create: createWorksheet,
      },
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
      undefined,
      { save } as any,
    );

    const events: Array<{ type?: string; message?: string }> = [];
    for await (const line of service.streamWorksheetUploadExtract(
      'teacher-1',
      'class-1',
      { title: 'Uploaded worksheet', sourceKind: 'TEACHER_UPLOAD' } as any,
      [
        {
          buffer: Buffer.from('pdf'),
          originalname: 'worksheet.pdf',
          mimetype: 'application/pdf',
        } as Express.Multer.File,
      ],
    )) {
      events.push(JSON.parse(line));
    }

    expect(save).not.toHaveBeenCalled();
    expect(createWorksheet).not.toHaveBeenCalled();
    expect(events[0]?.type).toBe('error');
    expect(events[0]?.message).toContain('port 8030');
  });
});

describe('TeacherClassroomService.updateWorksheet', () => {
  const questionOne = {
    id: '11111111-1111-4111-8111-111111111111',
    position: 0,
    kind: 'FREE_RESPONSE',
    questionRef: null,
    prompt: 'Q1',
    answer: null,
    marks: 1,
    options: null,
    solution: null,
    sourceLabel: null,
    metadata: null,
  };
  const questionTwo = {
    id: '22222222-2222-4222-8222-222222222222',
    position: 1,
    kind: 'FREE_RESPONSE',
    questionRef: null,
    prompt: 'Q2',
    answer: null,
    marks: 2,
    options: null,
    solution: null,
    sourceLabel: null,
    metadata: null,
  };

  function makeService(tx: {
    findMany: jest.Mock;
    deleteMany: jest.Mock;
    updateMany: jest.Mock;
    update: jest.Mock;
    create: jest.Mock;
    draftUpdate: jest.Mock;
  }) {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'teacher-1',
          role: 'TEACHER',
          tenantId: 'tenant-1',
          name: 'Teacher',
        }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'class-1',
          teacherId: 'teacher-1',
          tenantId: 'tenant-1',
        }),
      },
      worksheetDraft: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'worksheet-1',
          classId: 'class-1',
          questions: [questionOne, questionTwo],
          publishedAssignments: [],
        }),
        findUnique: jest.fn().mockResolvedValue({
          id: 'worksheet-1',
          classId: 'class-1',
          questions: [questionOne, questionTwo],
          publishedAssignments: [],
        }),
        update: tx.draftUpdate,
      },
      worksheetQuestion: {
        update: jest.fn(),
      },
      classAssignment: {
        update: jest.fn(),
      },
      $transaction: jest.fn().mockImplementation((callback) =>
        callback({
          worksheetQuestion: {
            findMany: tx.findMany,
            deleteMany: tx.deleteMany,
            updateMany: tx.updateMany,
            update: tx.update,
            create: tx.create,
          },
          worksheetDraft: {
            update: tx.draftUpdate,
          },
        }),
      ),
    };
    return new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );
  }

  it('upserts marks in place and keeps question ids', async () => {
    const updatedRow = { ...questionOne, marks: 1.5, prompt: 'Q1' };
    const tx = {
      findMany: jest.fn().mockResolvedValue([
        { id: questionOne.id, position: 0 },
        { id: questionTwo.id, position: 1 },
      ]),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      update: jest.fn().mockResolvedValue(updatedRow),
      create: jest.fn(),
      draftUpdate: jest.fn().mockResolvedValue({
        id: 'worksheet-1',
        questions: [{ ...questionOne, marks: 1.5 }, questionTwo],
        publishedAssignments: [],
      }),
    };
    const service = makeService(tx);

    const result = await service.updateWorksheet('teacher-1', 'class-1', 'worksheet-1', {
      questions: [
        {
          id: questionOne.id,
          position: 0,
          prompt: 'Q1',
          marks: 1.5,
        },
        {
          id: questionTwo.id,
          position: 1,
          prompt: 'Q2',
          marks: 2,
        },
      ],
    });

    expect(tx.deleteMany).not.toHaveBeenCalled();
    expect(tx.create).not.toHaveBeenCalled();
    expect(tx.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: questionOne.id },
        data: expect.objectContaining({ marks: 1.5, position: 0 }),
      }),
    );
    expect(tx.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: questionTwo.id },
        data: expect.objectContaining({ marks: 2, position: 1 }),
      }),
    );
    expect(result.questions[0].id).toBe(questionOne.id);
    expect(result.questions[0].marks).toBe(1.5);
    expect(result.questions[1].id).toBe(questionTwo.id);
  });

  it('refreshes published assignment gradingSetup after question persist', async () => {
    const tx = {
      findMany: jest.fn().mockResolvedValue([
        { id: questionOne.id, position: 0 },
        { id: questionTwo.id, position: 1 },
      ]),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      update: jest.fn().mockResolvedValue(questionOne),
      create: jest.fn(),
      draftUpdate: jest.fn().mockResolvedValue({
        id: 'worksheet-1',
        questions: [questionOne, questionTwo],
        publishedAssignments: [{ id: 'assignment-1' }],
      }),
    };
    const service = makeService(tx);
    const assignmentUpdate = jest.fn().mockResolvedValue({ id: 'assignment-1' });
    (service as any).prisma.classAssignment.update = assignmentUpdate;
    (service as any).prisma.worksheetDraft.findUnique.mockResolvedValue({
      id: 'worksheet-1',
      questions: [questionOne, questionTwo],
      publishedAssignments: [{ id: 'assignment-1', gradingSetup: { questions: [] } }],
    });

    await service.updateWorksheet('teacher-1', 'class-1', 'worksheet-1', {
      questions: [
        { id: questionOne.id, position: 0, prompt: 'Q1', marks: 1 },
        { id: questionTwo.id, position: 1, prompt: 'Q2', marks: 2 },
      ],
    });

    expect(assignmentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'assignment-1' },
        data: expect.objectContaining({ gradingSetup: expect.anything() }),
      }),
    );
  });

  it('updates a single question marks without rewriting siblings', async () => {
    const tx = {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      draftUpdate: jest.fn(),
    };
    const prismaUpdate = jest.fn().mockResolvedValue({ ...questionOne, marks: 1.5 });
    const service = makeService(tx);
    (service as any).prisma.worksheetQuestion.update = prismaUpdate;

    const updated = await service.updateWorksheetQuestionMarks(
      'teacher-1',
      'class-1',
      'worksheet-1',
      questionOne.id,
      1.5,
    );

    expect(prismaUpdate).toHaveBeenCalledWith({
      where: { id: questionOne.id },
      data: { marks: 1.5 },
    });
    expect(updated.marks).toBe(1.5);
    expect(tx.findMany).not.toHaveBeenCalled();
  });
});

describe('TeacherClassroomService question diagrams', () => {
  const questionId = '33333333-3333-4333-8333-333333333333';

  function makeDiagramService(question: Record<string, unknown>, pageAssets: unknown[] = []) {
    const questionUpdate = jest.fn().mockImplementation(async ({ data }: { data: { metadata: unknown } }) => ({
      ...question,
      metadata: data.metadata,
    }));
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'teacher-1',
          role: 'TEACHER',
          tenantId: 'tenant-1',
          name: 'Teacher',
        }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'class-1',
          teacherId: 'teacher-1',
          tenantId: 'tenant-1',
        }),
      },
      worksheetDraft: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'worksheet-1',
          classId: 'class-1',
          metadata: { pageAssets },
          questions: [question],
          publishedAssignments: [],
        }),
      },
      worksheetQuestion: {
        findFirst: jest.fn().mockResolvedValue(question),
        update: questionUpdate,
      },
    };
    const storage = { save: jest.fn().mockResolvedValue({ url: 'https://cdn/new.png' }) };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
      undefined,
      storage as any,
    );
    return { service, prisma, questionUpdate, storage };
  }

  it('splices the only diagram slot on Remove', async () => {
    const question = {
      id: questionId,
      worksheetDraftId: 'worksheet-1',
      metadata: {
        diagrams: [{ label: 'Fig. 1', diagramImageUrl: 'https://cdn/fig.png', assetId: 'FIG_1' }],
        diagramImageUrls: ['https://cdn/fig.png'],
      },
    };
    const { service, questionUpdate } = makeDiagramService(question);
    const result = await service.removeQuestionDiagram('teacher-1', 'class-1', 'worksheet-1', questionId, {
      partIndex: 0,
    });
    expect(result.diagramImageUrls).toEqual([]);
    expect(questionUpdate).toHaveBeenCalled();
    const saved = questionUpdate.mock.calls[0][0].data.metadata as {
      diagrams: unknown[];
      diagramImageUrls: string[];
    };
    expect(saved.diagrams).toEqual([]);
    expect(saved.diagramImageUrls).toEqual([]);
  });

  it('does not write when attaching an already-bound asset', async () => {
    const question = {
      id: questionId,
      worksheetDraftId: 'worksheet-1',
      metadata: {
        diagrams: [{ label: 'Fig. 1', diagramImageUrl: 'https://cdn/fig.png', assetId: 'FIG_1' }],
        diagramImageUrls: ['https://cdn/fig.png'],
      },
    };
    const { service, questionUpdate } = makeDiagramService(question, [
      { id: 'FIG_1', imageUrl: 'https://cdn/fig.png' },
    ]);
    const result = await service.attachQuestionDiagramFromAsset(
      'teacher-1',
      'class-1',
      'worksheet-1',
      questionId,
      { assetId: 'FIG_1' },
    );
    expect(questionUpdate).not.toHaveBeenCalled();
    expect(result.diagramImageUrls).toEqual(['https://cdn/fig.png']);
  });

  it('pushes a new diagram when partIndex is omitted and slots already exist', async () => {
    const question = {
      id: questionId,
      worksheetDraftId: 'worksheet-1',
      metadata: {
        diagrams: [{ label: 'Fig. 1', diagramImageUrl: 'https://cdn/old.png' }],
        diagramImageUrls: ['https://cdn/old.png'],
      },
    };
    const { service, questionUpdate } = makeDiagramService(question);
    const result = await service.uploadQuestionDiagram(
      'teacher-1',
      'class-1',
      'worksheet-1',
      questionId,
      { buffer: Buffer.from('img'), mimetype: 'image/png', originalname: 'shot.png' } as any,
      {},
    );
    expect(result.diagramImageUrls).toEqual(['https://cdn/old.png', 'https://cdn/new.png']);
    const saved = questionUpdate.mock.calls[0][0].data.metadata as {
      diagrams: Array<{ diagramImageUrl?: string }>;
    };
    expect(saved.diagrams).toHaveLength(2);
  });
});

describe('TeacherClassroomService quick-generate usage', () => {
  it('queries usage by classId and does not record usage on generate', async () => {
    const createMany = jest.fn();
    const usageFindMany = jest.fn().mockResolvedValue([]);
    const draftCreate = jest.fn().mockResolvedValue({ id: 'ws-1', questions: [], publishedAssignments: [] });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'teacher-1',
          role: 'TEACHER',
          tenantId: 'tenant-1',
          name: 'Teacher',
        }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'class-9a',
          teacherId: 'teacher-1',
          tenantId: 'tenant-1',
          subject: 'Mathematics',
          gradeLevel: 'CLASS_9',
        }),
      },
      worksheetQuestionUsage: {
        findMany: usageFindMany,
        createMany,
      },
      $transaction: jest.fn(async (fn: (tx: { worksheetDraft: { create: typeof draftCreate } }) => unknown) =>
        fn({ worksheetDraft: { create: draftCreate } }),
      ),
    };
    const planner = {
      planQuickWorksheet: jest.fn().mockResolvedValue({
        title: 'Worksheet',
        summary: { sectionCount: 1, itemCount: 1, totalPoints: 1 },
        sections: [
          {
            id: 'a',
            label: 'A',
            questionType: 'mcq',
            marksPerQuestion: 1,
            sectionPoints: 1,
            questions: [
              {
                kbQuestionId: 'kb-q1',
                position: 0,
                sectionId: 'a',
                sectionLabel: 'A',
                questionType: 'mcq',
                marks: 1,
                prompt: '2+2?',
                answer: '4',
                options: [{ id: 'A', body: '4' }, { id: 'B', body: '5' }],
                subQuestions: null,
                primaryConcept: 'C0232',
                bloomLevel: 'APPLY',
                difficulty: 'EASY',
                chapterNumber: 2,
                metadata: {},
              },
            ],
          },
        ],
        coverageReport: [],
        validation: { passed: true, warnings: [], checks: {} },
      }),
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      planner as any,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );

    await service.quickGenerateWorksheet('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'mathematics',
      difficulty: 'medium',
      chapterSelections: [{ documentId: 'doc-1', chapterNumber: 2 }],
      sections: [{ id: 'a', label: 'A', questionType: 'mcq', questionCount: 1, marksPerQuestion: 1 }],
    });

    expect(usageFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ classId: 'class-9a' }) }),
    );
    expect(usageFindMany.mock.calls.every((call) => call[0].where.teacherId == null)).toBe(true);
    expect(createMany).not.toHaveBeenCalled();
    expect(planner.planQuickWorksheet).toHaveBeenCalledWith(
      expect.any(Object),
      [],
      [],
    );
  });

  it('records usage by classId on publish, not generate', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const worksheet = {
      id: 'ws-1',
      title: 'Ch 2',
      classId: 'class-9a',
      metadata: { mode: 'quick' },
      questions: [
        {
          id: 'wq-1',
          position: 0,
          kind: 'MCQ',
          questionRef: 'kb-q1',
          prompt: '2+2?',
          answer: '4',
          marks: 1,
          options: [
            { id: 'A', body: '4' },
            { id: 'B', body: '5' },
            { id: 'C', body: '6' },
            { id: 'D', body: '7' },
          ],
          metadata: { questionType: 'mcq', suggestedMarks: 1 },
        },
      ],
    };
    const tx = {
      worksheetQuestion: { update: jest.fn().mockResolvedValue({}) },
      classAssignment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'asg-1', totalMarks: 1 }),
      },
      assignmentSubmission: { createMany: jest.fn() },
      worksheetDraft: { update: jest.fn() },
      worksheetQuestionUsage: {
        findMany: jest.fn().mockResolvedValue([]),
        createMany,
      },
    };
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'teacher-1',
          role: 'TEACHER',
          tenantId: 'tenant-1',
          name: 'Teacher',
        }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'class-9a',
          teacherId: 'teacher-1',
          tenantId: 'tenant-1',
          subject: 'Mathematics',
          gradeLevel: 'CLASS_9',
        }),
      },
      worksheetDraft: {
        findFirst: jest.fn().mockResolvedValue(worksheet),
      },
      classEnrollment: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    const service = new TeacherClassroomService(
      prisma as any,
      kbRepo,
      kbQuickCanonical,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );

    await service.publishWorksheetWithMarks('teacher-1', 'class-9a', 'ws-1', {
      marks: [{ worksheetQuestionId: 'wq-1', maxMarks: 1 }],
    });

    expect(createMany).toHaveBeenCalledWith({
      data: [{ teacherId: 'teacher-1', classId: 'class-9a', questionId: 'kb-q1' }],
    });
  });

  it('dumpAllNewIngest skips the 50-item cap, uniqueness lookup, and fallback books', async () => {
    const usageFindMany = jest.fn();
    const draftCreate = jest.fn().mockResolvedValue({ id: 'ws-dump', questions: [], publishedAssignments: [] });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'teacher-1',
          role: 'TEACHER',
          tenantId: 'tenant-1',
          name: 'Teacher',
        }),
      },
      teacherClass: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'class-9a',
          teacherId: 'teacher-1',
          tenantId: 'tenant-1',
          subject: 'Mathematics',
          gradeLevel: 'CLASS_9',
        }),
      },
      worksheetQuestionUsage: { findMany: usageFindMany },
      $transaction: jest.fn(async (fn: (tx: { worksheetDraft: { create: typeof draftCreate } }) => unknown) =>
        fn({ worksheetDraft: { create: draftCreate } }),
      ),
    };
    const dumpKb = {
      isEnabled: () => true,
      filterWorksheetSimpleSelections: jest.fn().mockResolvedValue([
        { documentId: 'new-ingest', chapterNumber: 6, sortOrder: 0, canonicalChapterId: 'class9_mathematics_06' },
      ]),
    };
    const dumpCanonical = {
      fetchCanonicalChaptersForQuickGenerate: jest.fn(),
      expandCanonicalChapterSelections: jest.fn().mockResolvedValue([
        { documentId: 'new-ingest', chapterNumber: 6, sortOrder: 0, canonicalChapterId: 'class9_mathematics_06' },
        { documentId: 'old-fallback', chapterNumber: 1, sortOrder: 1, canonicalChapterId: 'class9_mathematics_06' },
      ]),
    };
    const dumpPlanner = {
      planQuickWorksheet: jest.fn(),
      dumpAllNewIngestWorksheet: jest.fn().mockResolvedValue({
        title: 'Dump',
        summary: { sectionCount: 1, itemCount: 77, totalPoints: 77 },
        sections: [
          {
            id: 'section-a',
            label: 'Section A: Multiple Choice',
            questionType: 'mcq',
            marksPerQuestion: 1,
            sectionPoints: 77,
            questions: Array.from({ length: 77 }, (_, index) => ({
              kbQuestionId: `q${index + 1}`,
              position: index,
              sectionId: 'section-a',
              sectionLabel: 'Section A: Multiple Choice',
              questionType: 'mcq',
              marks: 1,
              prompt: `Q${index + 1}`,
              answer: 'A',
              options: ['A', 'B'],
              subQuestions: null,
              primaryConcept: null,
              bloomLevel: null,
              difficulty: 'MEDIUM',
              chapterNumber: 6,
              metadata: {},
            })),
          },
        ],
        coverageReport: [],
        validation: { passed: true, warnings: [], checks: {} },
      }),
    };
    const service = new TeacherClassroomService(
      prisma as any,
      dumpKb as any,
      dumpCanonical as any,
      dumpPlanner as any,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );

    await service.quickGenerateWorksheet('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'mathematics',
      difficulty: 'medium',
      dumpAllNewIngest: true,
      chapterSelections: [{ canonicalChapterId: 'class9_mathematics_06', chapterNumber: 6 }],
      sections: [{ id: 'a', label: 'A', questionType: 'mcq', questionCount: 77, marksPerQuestion: 1 }],
    });

    expect(usageFindMany).not.toHaveBeenCalled();
    expect(dumpPlanner.planQuickWorksheet).not.toHaveBeenCalled();
    expect(dumpPlanner.dumpAllNewIngestWorksheet).toHaveBeenCalledWith(
      expect.objectContaining({
        chapterSelections: [
          expect.objectContaining({ documentId: 'new-ingest', sortOrder: 0 }),
        ],
      }),
    );
    expect(dumpKb.filterWorksheetSimpleSelections).toHaveBeenCalledWith([
      expect.objectContaining({ documentId: 'new-ingest' }),
    ]);
    const created = draftCreate.mock.calls[0][0];
    expect(created.data.questions.create).toHaveLength(77);
    expect(created.data.metadata.dumpAllNewIngest).toBe(true);
  });
});

describe('TeacherClassroomService custom-select', () => {
  const classRoom = {
    id: 'class-9a',
    teacherId: 'teacher-1',
    tenantId: 'tenant-1',
    subject: 'Mathematics',
    gradeLevel: 'CLASS_9',
  };

  function makeService(overrides: {
    kbRepo?: Record<string, unknown>;
    kbQuickCanonical?: Record<string, unknown>;
    prisma?: Record<string, unknown>;
  } = {}) {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'teacher-1',
          role: 'TEACHER',
          tenantId: 'tenant-1',
          name: 'Teacher',
        }),
      },
      teacherClass: { findUnique: jest.fn().mockResolvedValue(classRoom) },
      worksheetQuestionUsage: { findMany: jest.fn().mockResolvedValue([]) },
      ontologyChapter: { findMany: jest.fn().mockResolvedValue([]) },
      ontologyConcept: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({
        worksheetDraft: { create: jest.fn().mockResolvedValue({ id: 'ws-custom', questions: [], publishedAssignments: [] }) },
      })),
      ...overrides.prisma,
    };
    return new TeacherClassroomService(
      prisma as any,
      { isEnabled: () => true, ...overrides.kbRepo } as any,
      {
        fetchCanonicalChaptersForQuickGenerate: jest.fn().mockResolvedValue([]),
        expandCanonicalChapterSelections: jest.fn().mockResolvedValue([
          { documentId: 'doc-1', chapterNumber: 1, canonicalChapterId: 'ch-1' },
        ]),
        ...overrides.kbQuickCanonical,
      } as any,
      quickPlanner,
      worksheetPdf,
      worksheetExtract,
      worksheetAiEdit,
    );
  }

  it('ranks browse results and marks used-in-class questions', async () => {
    const service = makeService({
      kbRepo: {
        fetchBrowseRankRows: jest.fn().mockResolvedValue([
          {
            id: 'q-high',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            qualityScore: 0.9,
            confidence: 0.9,
            options: ['A', 'B'],
          },
          {
            id: 'q-used',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            qualityScore: 0.9,
            confidence: 0.9,
            options: ['A', 'B'],
          },
        ]),
        fetchQuestionsByIds: jest.fn().mockImplementation(async (ids: string[]) =>
          ids.map((id) => ({
            id,
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: null,
            reasoningGraph: null,
            duplicateCluster: null,
            qualityScore: 0.9,
            marks: null,
            expectedTimeSec: null,
            body: `Body ${id}`,
            answer: 'A',
            options: ['A', 'B'],
            subQuestions: null,
            concepts: [],
            confidence: 0.9,
          })),
        ),
      },
      prisma: {
        worksheetQuestionUsage: {
          findMany: jest.fn().mockResolvedValue([
            { questionId: 'q-used', usedAt: new Date('2026-08-01T00:00:00.000Z') },
          ]),
        },
      },
    });

    const result = await service.listKbQuestions('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Mathematics',
      canonicalChapterId: 'ch-1',
      questionType: 'mcq',
    });

    expect(result.total).toBe(2);
    expect(result.items[0].id).toBe('q-high');
    expect(result.items[0].usedInClass).toBe(false);
    expect(result.items[1].id).toBe('q-used');
    expect(result.items[1].usedInClass).toBe(true);
    expect(result.items[1].lastUsedAt).toBe('2026-08-01T00:00:00.000Z');
    expect(result.sectionCounts.mcq).toBe(2);
  });

  it('omits questions whose LaTeX still cannot render after wrap and repair', async () => {
    const service = makeService({
      kbRepo: {
        fetchBrowseRankRows: jest.fn().mockResolvedValue([
          {
            id: 'q-ok',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            qualityScore: 0.9,
            confidence: 0.9,
            options: ['A', 'B'],
          },
          {
            id: 'q-broken',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            qualityScore: 0.99,
            confidence: 0.99,
            options: ['A', 'B'],
          },
        ]),
        fetchQuestionsByIds: jest.fn().mockImplementation(async (ids: string[]) =>
          ids.map((id) => ({
            id,
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: null,
            reasoningGraph: null,
            duplicateCluster: null,
            qualityScore: 0.9,
            marks: null,
            expectedTimeSec: null,
            body: id === 'q-broken' ? '\\frac{1}{' : `Body ${id}`,
            answer: 'A',
            options: id === 'q-broken' ? [{ key: 'A', text: '\\frac{1}{' }, { key: 'B', text: '2' }] : ['A', 'B'],
            subQuestions: null,
            concepts: [],
            confidence: 0.9,
          })),
        ),
      },
      prisma: {
        worksheetQuestionUsage: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      },
    });

    const result = await service.listKbQuestions('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Mathematics',
      canonicalChapterId: 'ch-1',
      questionType: 'mcq',
    });

    expect(result.total).toBe(1);
    expect(result.items.map((item: { id: string }) => item.id)).toEqual(['q-ok']);
    expect(result.sectionCounts.mcq).toBe(1);
  });

  it('lists worksheet_simple document questions before older-book questions', async () => {
    const service = makeService({
      kbQuickCanonical: {
        expandCanonicalChapterSelections: jest.fn().mockResolvedValue([
          { documentId: 'simple', chapterNumber: 6, canonicalChapterId: 'class12_mathematics_06', sortOrder: 0, weight: 1 },
          { documentId: 'old', chapterNumber: 6, canonicalChapterId: 'class12_mathematics_06', sortOrder: 1, weight: 1 },
        ]),
      },
      kbRepo: {
        fetchBrowseRankRows: jest.fn().mockResolvedValue([
          {
            id: 'old-high',
            documentId: 'old',
            chapterNumber: 6,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            qualityScore: 0.99,
            confidence: 0.99,
            options: ['A', 'B'],
          },
          {
            id: 'simple-low',
            documentId: 'simple',
            chapterNumber: 6,
            questionType: 'mcq',
            difficulty: 'HARD',
            bloomLevel: 'CREATE',
            qualityScore: 0.1,
            confidence: 0.1,
            options: ['A', 'B'],
          },
        ]),
        fetchQuestionsByIds: jest.fn().mockImplementation(async (ids: string[]) =>
          ids.map((id) => ({
            id,
            documentId: id === 'simple-low' ? 'simple' : 'old',
            chapterNumber: 6,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: null,
            reasoningGraph: null,
            duplicateCluster: null,
            qualityScore: 0.5,
            marks: null,
            expectedTimeSec: null,
            body: `Body ${id}`,
            answer: 'A',
            options: ['A', 'B'],
            subQuestions: null,
            concepts: [],
            confidence: 0.5,
          })),
        ),
      },
    });

    const result = await service.listKbQuestions('teacher-1', 'class-9a', {
      classLevel: '12',
      subject: 'Mathematics',
      canonicalChapterId: 'class12_mathematics_06',
      questionType: 'mcq',
    });

    expect(result.items.map((item) => item.id)).toEqual(['simple-low', 'old-high']);
  });

  it('paginates ranked browse results without dropping used questions', async () => {
    const service = makeService({
      kbRepo: {
        fetchBrowseRankRows: jest.fn().mockResolvedValue([
          {
            id: 'q-low',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            qualityScore: 0.1,
            confidence: 0.1,
            options: ['A', 'B'],
          },
          {
            id: 'q-high',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            qualityScore: 0.9,
            confidence: 0.9,
            options: ['A', 'B'],
          },
          {
            id: 'q-mid',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'short_answer',
            difficulty: 'HARD',
            bloomLevel: 'APPLY',
            qualityScore: 0.8,
            confidence: 0.8,
            options: null,
          },
        ]),
        fetchQuestionsByIds: jest.fn().mockImplementation(async (ids: string[]) =>
          ids.map((id) => ({
            id,
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: id === 'q-mid' ? 'short_answer' : 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: null,
            reasoningGraph: null,
            duplicateCluster: null,
            qualityScore: 0.5,
            marks: null,
            expectedTimeSec: null,
            body: `Body ${id}`,
            answer: 'A',
            options: id === 'q-mid' ? null : ['A', 'B'],
            subQuestions: null,
            concepts: [],
            confidence: 0.5,
          })),
        ),
      },
    });

    const result = await service.listKbQuestions('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Mathematics',
      canonicalChapterId: 'ch-1',
      questionType: 'mcq',
      offset: '1',
      limit: '1',
    });

    expect(result.total).toBe(2);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe('q-low');
    expect(result.offset).toBe(1);
    expect(result.limit).toBe(1);
    expect(result.sectionCounts).toEqual({
      mcq: 2,
      very_short: 0,
      short: 1,
      long: 0,
      case_study: 0,
    });
  });

  it('lists only ontology concepts for the selected chapter', async () => {
    const service = makeService({
      prisma: {
        ontologyChapter: {
          findMany: jest.fn().mockResolvedValue([{ chapterCode: 'C9-CH05-CIRCLES' }]),
        },
        ontologyConcept: {
          findMany: jest.fn().mockResolvedValue([
            { conceptCode: 'CON_C9CIRC_CHORD', conceptId: 'C0242', conceptName: 'Chord Properties' },
            { conceptCode: 'CON_C9CIRC_CIRCLE', conceptId: 'C0241', conceptName: 'Circle Geometry & Measurement' },
          ]),
        },
      },
    });

    const result = await service.listKbConcepts('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Mathematics',
      canonicalChapterId: 'class9_mathematics_05',
      chapterNumber: '5',
    });

    expect(result.items).toEqual([
      {
        code: 'CON_C9CIRC_CHORD',
        name: 'Chord Properties',
        codes: ['CON_C9CIRC_CHORD', 'C0242'],
      },
      {
        code: 'CON_C9CIRC_CIRCLE',
        name: 'Circle Geometry & Measurement',
        codes: ['CON_C9CIRC_CIRCLE', 'C0241'],
      },
    ]);
    expect(result.items.some((item) => /real_numbers|circumference|general/i.test(item.code))).toBe(false);
    expect(result.items.some((item) => /C0232|CON_/i.test(item.name))).toBe(false);
  });

  it('lists physics ontology concepts and ignores motion ingest slugs', async () => {
    const service = makeService({
      prisma: {
        ontologyChapter: {
          findMany: jest.fn().mockResolvedValue([
            { chapterCode: 'P9-CH04-MOTION' },
            { chapterCode: 'P9-CH06-FORCES' },
          ]),
        },
        ontologyConcept: {
          findMany: jest.fn().mockResolvedValue([
            { conceptCode: 'C0401', conceptId: 'PC0401', conceptName: 'Motion and Position' },
            { conceptCode: 'C0403', conceptId: 'PC0403', conceptName: 'Average Speed and Average Velocity' },
          ]),
        },
      },
    });

    const result = await service.listKbConcepts('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Science',
      canonicalChapterId: 'class9_science_04',
      chapterNumber: '4',
    });

    expect(result.items.map((item) => item.code)).toEqual(['C0403', 'C0401']);
    expect(result.items.map((item) => item.name)).toEqual([
      'Average Speed and Average Velocity',
      'Motion and Position',
    ]);
    expect(result.items[1].codes).toEqual(['C0401', 'PC0401']);
  });

  it('uses Ganita Manjari chapter codes even when the DB still has classic NCERT Class 9 codes', async () => {
    const findConcepts = jest.fn().mockResolvedValue([
      { conceptCode: 'CON_C9COORD_PLANE', conceptId: 'C0227', conceptName: 'Cartesian Plane' },
    ]);
    const service = makeService({
      prisma: {
        ontologyChapter: {
          findMany: jest.fn().mockResolvedValue([{ chapterCode: 'C9-CH01-NUMBER-SYSTEMS' }]),
        },
        ontologyConcept: { findMany: findConcepts },
      },
    });

    await service.listKbConcepts('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Mathematics',
      canonicalChapterId: 'class9_mathematics_01',
      chapterNumber: '1',
    });

    expect(findConcepts).toHaveBeenCalledWith(expect.objectContaining({
      where: { chapterCode: 'C9-CH01-COORDINATE-GEOM', status: 'active' },
    }));
  });

  it('returns no concept options when the chapter has no ontology', async () => {
    const service = makeService();
    const result = await service.listKbConcepts('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Science',
      canonicalChapterId: 'class9_science_01',
      chapterNumber: '1',
    });
    expect(result.items).toEqual([]);
  });

  it('requires a chapter before listing concepts', async () => {
    const service = makeService();
    await expect(
      service.listKbConcepts('teacher-1', 'class-9a', {
        classLevel: '9',
        subject: 'Mathematics',
      }),
    ).rejects.toThrow('Select a chapter to browse questions.');
  });

  it('filters browse questions by concept and recounts section tabs', async () => {
    const service = makeService({
      kbRepo: {
        fetchBrowseRankRows: jest.fn().mockResolvedValue([
          {
            id: 'q-poly-mcq',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: 'C0232',
            qualityScore: 0.9,
            confidence: 0.9,
            options: ['A', 'B'],
          },
          {
            id: 'q-other-mcq',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: 'C0999',
            qualityScore: 0.8,
            confidence: 0.8,
            options: ['A', 'B'],
          },
          {
            id: 'q-poly-short',
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: 'short_answer',
            difficulty: 'HARD',
            bloomLevel: 'APPLY',
            primaryConcept: 'C0232',
            qualityScore: 0.7,
            confidence: 0.7,
            options: null,
          },
        ]),
        fetchQuestionsByIds: jest.fn().mockImplementation(async (ids: string[]) =>
          ids.map((id) => ({
            id,
            documentId: 'doc-1',
            chapterNumber: 1,
            questionType: id === 'q-poly-short' ? 'short_answer' : 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: 'C0232',
            reasoningGraph: null,
            duplicateCluster: null,
            qualityScore: 0.5,
            marks: null,
            expectedTimeSec: null,
            body: `Body ${id}`,
            answer: 'A',
            options: id === 'q-poly-short' ? null : ['A', 'B'],
            subQuestions: null,
            concepts: [],
            confidence: 0.5,
          })),
        ),
      },
      prisma: {
        ontologyConcept: {
          findMany: jest.fn().mockResolvedValue([
            { conceptCode: 'CON_C9POLY_ZERO', conceptId: 'C0232', conceptName: 'Evaluation, Zeros & Linear Equations' },
          ]),
        },
      },
    });

    const result = await service.listKbQuestions('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Mathematics',
      canonicalChapterId: 'ch-1',
      questionType: 'mcq',
      concept: 'C0232',
    });

    expect(result.items.map((item) => item.id)).toEqual(['q-poly-mcq']);
    expect(result.total).toBe(1);
    expect(result.sectionCounts).toEqual({
      mcq: 1,
      very_short: 0,
      short: 1,
      long: 0,
      case_study: 0,
    });
  });

  it('filters browse questions by ontology ID or code and excludes ingest slugs', async () => {
    const service = makeService({
      kbRepo: {
        fetchBrowseRankRows: jest.fn().mockResolvedValue([
          {
            id: 'q-id',
            documentId: 'doc-1',
            chapterNumber: 5,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: 'C0242',
            qualityScore: 0.9,
            confidence: 0.9,
            options: ['A', 'B'],
          },
          {
            id: 'q-code',
            documentId: 'doc-1',
            chapterNumber: 5,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: 'CON_C9CIRC_CHORD',
            qualityScore: 0.8,
            confidence: 0.8,
            options: ['A', 'B'],
          },
          {
            id: 'q-ingest',
            documentId: 'doc-1',
            chapterNumber: 5,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: 'chord_properties',
            qualityScore: 0.95,
            confidence: 0.9,
            options: ['A', 'B'],
          },
        ]),
        fetchQuestionsByIds: jest.fn().mockImplementation(async (ids: string[]) =>
          ids.map((id) => ({
            id,
            documentId: 'doc-1',
            chapterNumber: 5,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: id === 'q-code' ? 'CON_C9CIRC_CHORD' : 'C0242',
            reasoningGraph: null,
            duplicateCluster: null,
            qualityScore: 0.5,
            marks: null,
            expectedTimeSec: null,
            body: `Body ${id}`,
            answer: 'A',
            options: ['A', 'B'],
            subQuestions: null,
            concepts: [],
            confidence: 0.5,
          })),
        ),
      },
      prisma: {
        ontologyConcept: {
          findMany: jest.fn().mockResolvedValue([
            { conceptCode: 'CON_C9CIRC_CHORD', conceptId: 'C0242', conceptName: 'Chord Properties' },
          ]),
        },
      },
    });

    const result = await service.listKbQuestions('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Mathematics',
      canonicalChapterId: 'class9_mathematics_05',
      questionType: 'mcq',
      concept: 'CON_C9CIRC_CHORD',
    });
    expect(result.items.map((item) => item.id).sort()).toEqual(['q-code', 'q-id']);
    expect(result.total).toBe(2);
    expect(result.sectionCounts.mcq).toBe(2);
  });

  it('does not match ingest slugs when the requested concept is not an ontology id', async () => {
    const service = makeService({
      kbRepo: {
        fetchBrowseRankRows: jest.fn().mockResolvedValue([
          {
            id: 'q-ingest',
            documentId: 'doc-1',
            chapterNumber: 5,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'REMEMBER',
            primaryConcept: 'chord_properties',
            qualityScore: 0.9,
            confidence: 0.9,
            options: ['A', 'B'],
          },
        ]),
        fetchQuestionsByIds: jest.fn().mockResolvedValue([]),
      },
    });

    const result = await service.listKbQuestions('teacher-1', 'class-9a', {
      classLevel: '9',
      subject: 'Mathematics',
      canonicalChapterId: 'class9_mathematics_05',
      questionType: 'mcq',
      concept: 'chord_properties',
    });
    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
    expect(result.sectionCounts.mcq).toBe(0);
  });

  it('requires a chapter before listing questions', async () => {
    const service = makeService();
    await expect(
      service.listKbQuestions('teacher-1', 'class-9a', {
        classLevel: '9',
        subject: 'Mathematics',
        questionType: 'mcq',
      }),
    ).rejects.toThrow('Select a chapter to browse questions.');
  });

  it('creates a READY custom-select draft grouped by type', async () => {
    const draftCreate = jest.fn().mockResolvedValue({ id: 'ws-custom', questions: [{ id: '1' }], publishedAssignments: [] });
    const service = makeService({
      kbRepo: {
        fetchQuestionsByIds: jest.fn().mockResolvedValue([
          {
            id: '11111111-1111-1111-1111-111111111111',
            documentId: 'doc-1',
            chapterNumber: 2,
            questionType: 'mcq',
            difficulty: 'MEDIUM',
            bloomLevel: 'APPLY',
            primaryConcept: 'alg',
            reasoningGraph: null,
            duplicateCluster: null,
            qualityScore: 0.8,
            marks: 4,
            expectedTimeSec: null,
            body: 'MCQ body',
            answer: 'A',
            options: ['A', 'B'],
            subQuestions: null,
            concepts: [],
            confidence: 0.8,
          },
          {
            id: '22222222-2222-2222-2222-222222222222',
            documentId: 'doc-1',
            chapterNumber: 2,
            questionType: 'short_answer',
            difficulty: 'HARD',
            bloomLevel: 'APPLY',
            primaryConcept: 'alg',
            reasoningGraph: null,
            duplicateCluster: null,
            qualityScore: 0.8,
            marks: 4,
            expectedTimeSec: null,
            body: 'Short body',
            answer: '42',
            options: null,
            subQuestions: null,
            concepts: [],
            confidence: 0.8,
          },
        ]),
      },
      prisma: {
        $transaction: jest.fn(async (fn: (tx: { worksheetDraft: { create: typeof draftCreate } }) => unknown) =>
          fn({ worksheetDraft: { create: draftCreate } }),
        ),
      },
    });

    await service.customSelectWorksheet('teacher-1', 'class-9a', {
      questionIds: [
        '22222222-2222-2222-2222-222222222222',
        '11111111-1111-1111-1111-111111111111',
      ],
      classLevel: '9',
      subject: 'Mathematics',
      chapterSelections: [{ title: 'Polynomials', chapterNumber: 2 }],
    });

    const created = draftCreate.mock.calls[0][0];
    expect(created.data.status).toBe('READY');
    expect(created.data.metadata.mode).toBe('custom-select');
    expect(created.data.questions.create[0].questionRef).toBe('11111111-1111-1111-1111-111111111111');
    expect(created.data.questions.create[0].marks).toBe(1);
    expect(created.data.questions.create[1].questionRef).toBe('22222222-2222-2222-2222-222222222222');
    expect(created.data.questions.create[1].marks).toBe(3);
    expect(created.data.metadata.sections.map((section: { questionType: string }) => section.questionType)).toEqual([
      'mcq',
      'short',
    ]);
  });

  it('rejects selected questions that are no longer in the bank', async () => {
    const service = makeService({
      kbRepo: {
        fetchQuestionsByIds: jest.fn().mockResolvedValue([]),
      },
    });
    await expect(
      service.customSelectWorksheet('teacher-1', 'class-9a', {
        questionIds: ['11111111-1111-1111-1111-111111111111'],
      }),
    ).rejects.toThrow('One or more selected questions are no longer available.');
  });
});

