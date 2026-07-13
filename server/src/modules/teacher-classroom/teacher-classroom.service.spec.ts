import { ForbiddenException } from '@nestjs/common';
import { TeacherClassroomService } from './teacher-classroom.service';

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
    const service = new TeacherClassroomService(prisma as any);

    await expect(service.getAccessibleClass('teacher-1', 'class-1')).rejects.toBeInstanceOf(ForbiddenException);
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
            status: 'GRADED',
            submittedAt: now,
            marksScored: 8,
            maxMarks: 10,
            assignment: { id: 'assignment-1', title: 'Linear Equations', dueAt: now, status: 'PUBLISHED' },
            answerCopies: [{ id: 'copy-1', kind: 'PDF', fileUrl: '/copy.pdf', fileName: 'copy.pdf', textContent: null, ocrText: null }],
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
    const service = new TeacherClassroomService(prisma as any);

    const result = await service.getStudentAnalytics('teacher-1', 'class-1', 'student-1');

    expect(result.student.email).toBe('asha@example.com');
    expect(result.assignments[0].answerCopies[0].fileName).toBe('copy.pdf');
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
          questions: [{ position: 0, prompt: 'Q1', answer: '2/3', marks: 5, sourceLabel: 'NCERT' }],
          publishedAssignments: [],
        }),
      },
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([{ studentId: 'student-1' }]),
      },
      $transaction: jest.fn().mockImplementation((callback) => callback({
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
      })),
    };
    const service = new TeacherClassroomService(prisma as any);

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
          questions: [{ position: 0, prompt: 'Q1', answer: '2/3', marks: 5, sourceLabel: 'NCERT' }],
          publishedAssignments: [{ id: 'assignment-1', title: 'Fractions practice', status: 'DRAFT', dueAt: null, publishedAt: null }],
        }),
      },
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn().mockImplementation((callback) => callback({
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
      })),
    };
    const service = new TeacherClassroomService(prisma as any);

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
    const service = new TeacherClassroomService(prisma as any, undefined, { save } as any);

    await service.uploadWorksheet(
      'teacher-1',
      'class-1',
      { title: 'Uploaded worksheet', sourceKind: 'TEACHER_UPLOAD' } as any,
      {
        buffer: Buffer.from('pdf'),
        originalname: 'worksheet.pdf',
        mimetype: 'application/pdf',
      } as Express.Multer.File,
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

  it('marks uploaded worksheet homework from the saved worksheet file instead of placeholder text', async () => {
    const save = jest.fn().mockResolvedValue({
      key: 'student-submissions/class-1/assignment-1/student-1/answer.pdf',
      sizeBytes: 256,
      url: '/uploads/student-submissions/class-1/assignment-1/student-1/answer.pdf',
    });
    const readUrl = jest.fn().mockResolvedValue({
      buffer: Buffer.from('worksheet-pdf'),
      fileName: 'mixed2.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 512,
    });
    const ocrMarkWrongNoteStream = jest.fn().mockImplementation(async function* () {
      yield { type: 'stage', stage: 'OCR workflow: reading uploaded image/PDF content' };
      yield {
        type: 'result',
        data: {
          savedWrongNote: false,
          ocr: { text: 'answer ocr' },
        },
      };
    });
    const updateAnswerCopy = jest.fn().mockResolvedValue({ id: 'copy-1' });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'student-1', role: 'STUDENT', tenantId: 'tenant-1', name: 'Student' }),
      },
      classEnrollment: {
        findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }),
      },
      classAssignment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'assignment-1',
          title: 'mixed2',
          instructions: 'Complete the worksheet and submit your work.',
          totalMarks: 2,
          fileUrl: '/uploads/teacher-classroom/class-1/worksheets/teacher-1/mixed2.pdf',
          fileName: 'mixed2.pdf',
          mimeType: 'application/pdf',
          classRoom: { gradeLevel: 'CLASS_12' },
          worksheetDraft: {
            title: 'mixed2',
            questions: [{ position: 0, prompt: 'Add your worksheet questions here.', answer: null, marks: 2, sourceLabel: null }],
          },
        }),
      },
      studentAnswerCopy: {
        findUnique: jest.fn().mockResolvedValue({ id: 'copy-1', metadata: { uploadedFrom: 'student-classroom' } }),
        update: updateAnswerCopy,
      },
      $transaction: jest.fn().mockImplementation((callback) => callback({
        assignmentSubmission: {
          upsert: jest.fn().mockResolvedValue({ id: 'submission-1' }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 'submission-1',
            status: 'SUBMITTED',
            answerText: 'typed note should not override answer file',
            answerCopies: [],
            student: { id: 'student-1', name: 'Student', email: 'student@example.com', gradeLevel: 'CLASS_12' },
          }),
        },
        studentAnswerCopy: {
          create: jest.fn().mockResolvedValue({ id: 'copy-1' }),
        },
      })),
    };
    const service = new TeacherClassroomService(
      prisma as any,
      undefined,
      { save, readUrl } as any,
      { ocrMarkWrongNoteStream } as any,
    );

    const result = await service.submitStudentAssignment('student-1', 'class-1', 'assignment-1', {
      answerText: 'typed note should not override answer file',
      file: {
        buffer: Buffer.from('answer-pdf'),
        originalname: 'answer.pdf',
        mimetype: 'application/pdf',
      } as Express.Multer.File,
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(result.wrongNoteMessage).toBe('Submission saved. AI is reviewing your work in the background.');
    expect(readUrl).toHaveBeenCalledWith('/uploads/teacher-classroom/class-1/worksheets/teacher-1/mixed2.pdf', {
      fileName: 'mixed2.pdf',
      mimeType: 'application/pdf',
    });
    expect(ocrMarkWrongNoteStream).toHaveBeenCalledWith(
      'student-1',
      expect.arrayContaining([
        expect.objectContaining({ originalname: 'mixed2.pdf', mimetype: 'application/pdf' }),
        expect.objectContaining({ originalname: 'answer.pdf', mimetype: 'application/pdf' }),
      ]),
      expect.objectContaining({
        classLevel: 12,
        question: undefined,
        studentAnswer: undefined,
      }),
    );
    expect(updateAnswerCopy).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'copy-1' },
      data: expect.objectContaining({
        metadata: expect.objectContaining({
          aiReview: expect.objectContaining({ status: 'done' }),
        }),
      }),
    }));
  });

  it('marks text-only submissions against worksheet question text', async () => {
    const evaluateAndRecordWrongNoteAnswer = jest.fn().mockResolvedValue({
      savedWrongNote: true,
      message: 'AI review complete. Wrong-note library updated from this submission.',
      result: { answer: 'x = 2' },
    });
    const updateAnswerCopy = jest.fn().mockResolvedValue({ id: 'copy-1' });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'student-1', role: 'STUDENT', tenantId: 'tenant-1', name: 'Student' }),
      },
      classEnrollment: {
        findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }),
      },
      classAssignment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'assignment-1',
          title: 'Linear equations',
          instructions: 'Solve the worksheet.',
          totalMarks: 2,
          fileUrl: null,
          fileName: null,
          mimeType: null,
          classRoom: { gradeLevel: 'CLASS_10' },
          worksheetDraft: {
            title: 'Linear equations',
            questions: [{ position: 1, prompt: 'Solve x + 3 = 5.', answer: 'x = 2', marks: 2, sourceLabel: 'Teacher' }],
          },
        }),
      },
      studentAnswerCopy: {
        findUnique: jest.fn().mockResolvedValue({ id: 'copy-1', metadata: { uploadedFrom: 'student-classroom' } }),
        update: updateAnswerCopy,
      },
      $transaction: jest.fn().mockImplementation((callback) => callback({
        assignmentSubmission: {
          upsert: jest.fn().mockResolvedValue({ id: 'submission-1' }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 'submission-1',
            status: 'SUBMITTED',
            answerText: 'x = 3',
            answerCopies: [{
              id: 'copy-1',
              kind: 'TEXT',
              fileUrl: null,
              fileName: null,
              mimeType: null,
              textContent: 'x = 3',
              ocrText: null,
              metadata: { aiReview: { status: 'processing', message: 'AI is reviewing your typed submission.', savedWrongNote: false, updatedAt: '2026-07-13T00:00:00.000Z' } },
              createdAt: new Date('2026-07-13T00:00:00.000Z'),
            }],
            student: { id: 'student-1', name: 'Student', email: 'student@example.com', gradeLevel: 'CLASS_10' },
          }),
        },
        studentAnswerCopy: {
          create: jest.fn().mockResolvedValue({ id: 'copy-1' }),
        },
      })),
    };
    const service = new TeacherClassroomService(
      prisma as any,
      undefined,
      undefined,
      { evaluateAndRecordWrongNoteAnswer } as any,
    );

    const result = await service.submitStudentAssignment('student-1', 'class-1', 'assignment-1', {
      answerText: 'x = 3',
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(result.aiReview).toEqual(expect.objectContaining({ status: 'processing' }));
    expect(evaluateAndRecordWrongNoteAnswer).toHaveBeenCalledWith('student-1', expect.objectContaining({
      classLevel: 10,
      question: expect.stringContaining('Solve x + 3 = 5.'),
      studentAnswer: 'x = 3',
    }));
    expect(updateAnswerCopy).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'copy-1' },
      data: expect.objectContaining({
        metadata: expect.objectContaining({
          aiReview: expect.objectContaining({ status: 'done', savedWrongNote: true }),
        }),
      }),
    }));
  });
});
