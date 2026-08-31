import { Test } from '@nestjs/testing';
import { AssignmentGradingStatus, AssignmentSubmissionStatus } from '@prisma/client';
import { AssignmentGradingService } from './assignment-grading.service';
import { CorrectorService } from './corrector.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { HomeworkCaptureService } from '../memory/homework-capture.service';

describe('AssignmentGradingService', () => {
  it('sets releasedToStudentAt when autoReleaseGrades is true', async () => {
    const updateMock = jest.fn().mockResolvedValue({});
    const prisma = {
      assignmentSubmission: {
        findUnique: jest.fn().mockImplementation(async (args: { select?: { gradingArtifacts?: boolean } }) => {
          if (args?.select?.gradingArtifacts) {
            return { gradingArtifacts: null };
          }
          return {
          id: 'sub-1',
          studentId: 'student-1',
          submittedAt: new Date('2026-07-08T10:00:00Z'),
          student: { id: 'student-1', name: 'Ankit' },
          answerCopies: [{
            blobKey: 'student-submissions/test.pdf',
            fileUrl: '/uploads/student-submissions/test.pdf',
            fileName: 'test.pdf',
            mimeType: 'application/pdf',
          }],
          assignment: {
            title: 'Algebra HW',
            gradingEnabled: true,
            autoReleaseGrades: true,
            gradingSetup: { questions: [] },
            classRoom: { gradeLevel: 'CLASS_8' },
            worksheetDraft: { questions: [], chapterLabel: 'Linear Equations' },
          },
          };
        }),
        update: updateMock,
      },
      assignmentQuestionGrade: {
        deleteMany: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(async (callback: (tx: typeof prisma) => Promise<void>) => callback(prisma)),
    } as unknown as PrismaService;

    const storage = {
      resolveKey: jest.fn((key: string) => key),
      read: jest.fn().mockResolvedValue({
        buffer: Buffer.from('pdf'),
        key: 'student-submissions/test.pdf',
        contentType: 'application/pdf',
      }),
    } as unknown as StorageService;

    const corrector = {
      markCandidate: jest.fn().mockResolvedValue({
        totalAwarded: 8,
        totalPossible: 10,
        items: [{
          questionNumber: '1',
          question: 'Solve x + 2 = 5',
          extracted: {
            studentAnswer: '3',
            studentWork: 'x = 3',
            hasStudentWork: true,
            extractionConfidence: 0.95,
          },
          marking: {
            awardedMarks: 8,
            totalMarks: 10,
            markingRationale: 'Correct',
            overallFeedback: 'Well done',
            strengths: ['Clear steps'],
            conceptualWeaknesses: [],
            improvementFocus: 'Keep practicing',
            evidence: {
              process: { stepCount: 2, hasStudentWork: true, isComplete: true },
              dimensions: [],
              misconceptions: [],
              confidences: { ocr: 0.95, llm: 0.9, overall: 0.9 },
            },
          },
        }],
      }),
    } as unknown as CorrectorService;

    const afterHomeworkGraded = jest.fn().mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      providers: [
        AssignmentGradingService,
        { provide: PrismaService, useValue: prisma },
        { provide: StorageService, useValue: storage },
        { provide: CorrectorService, useValue: corrector },
        { provide: HomeworkCaptureService, useValue: { afterHomeworkGraded } },
      ],
    }).compile();

    const service = moduleRef.get(AssignmentGradingService);
    await service.gradeSubmission({
      submissionId: 'sub-1',
      assignmentId: 'assignment-1',
      studentId: 'student-1',
    });

    expect(storage.read).toHaveBeenCalledWith('student-submissions/test.pdf');

    const finalUpdate = updateMock.mock.calls.at(-1)?.[0];
    expect(finalUpdate.data.gradingStatus).toBe(AssignmentGradingStatus.COMPLETED);
    expect(finalUpdate.data.status).toBe(AssignmentSubmissionStatus.GRADED);
    expect(finalUpdate.data.releasedToStudentAt).toBeInstanceOf(Date);
    expect(afterHomeworkGraded).toHaveBeenCalledWith(
      expect.objectContaining({
        submissionId: 'sub-1',
        studentId: 'student-1',
        items: expect.arrayContaining([
          expect.objectContaining({
            marking: expect.objectContaining({ evidence: expect.any(Object) }),
            modelSolution: null,
          }),
        ]),
      }),
    );

    const gradeCreate = (prisma.assignmentQuestionGrade.create as jest.Mock).mock.calls[0]?.[0];
    expect(gradeCreate.data.markingSchemaVersion).toBe('homework-evidence@2');
    expect(gradeCreate.data.marking.schemaVersion).toBe('homework-evidence@2');
    expect(gradeCreate.data.marking.evidence).toBeDefined();
  });

  it('backfills physics pack subject from the classroom when gradingSetup omits it', async () => {
    const updateMock = jest.fn().mockResolvedValue({});
    const prisma = {
      assignmentSubmission: {
        findUnique: jest.fn().mockImplementation(async (args: { select?: { gradingArtifacts?: boolean } }) => {
          if (args?.select?.gradingArtifacts) {
            return { gradingArtifacts: null };
          }
          return {
            id: 'sub-physics',
            studentId: 'student-1',
            submittedAt: new Date('2026-07-08T10:00:00Z'),
            student: { id: 'student-1', name: 'Ankit' },
            answerCopies: [{
              blobKey: 'student-submissions/test.pdf',
              fileUrl: '/uploads/student-submissions/test.pdf',
              fileName: 'test.pdf',
              mimeType: 'application/pdf',
            }],
            assignment: {
              title: 'Physics HW',
              gradingEnabled: true,
              autoReleaseGrades: false,
              gradingSetup: { questions: [], marks: [] },
              classRoom: { gradeLevel: 'CLASS_12', subject: 'physics' },
              worksheetDraft: { questions: [], chapterLabel: 'Electrostatics' },
            },
          };
        }),
        update: updateMock,
      },
      assignmentQuestionGrade: {
        deleteMany: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(async (callback: (tx: typeof prisma) => Promise<void>) => callback(prisma)),
    } as unknown as PrismaService;

    const markCandidate = jest.fn().mockResolvedValue({
      totalAwarded: 0,
      totalPossible: 0,
      items: [],
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        AssignmentGradingService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: StorageService,
          useValue: {
            resolveKey: jest.fn((key: string) => key),
            read: jest.fn().mockResolvedValue({
              buffer: Buffer.from('pdf'),
              key: 'student-submissions/test.pdf',
              contentType: 'application/pdf',
            }),
          },
        },
        { provide: CorrectorService, useValue: { markCandidate } },
        { provide: HomeworkCaptureService, useValue: { afterHomeworkGraded: jest.fn() } },
      ],
    }).compile();

    await moduleRef.get(AssignmentGradingService).gradeSubmission({
      submissionId: 'sub-physics',
      assignmentId: 'assignment-1',
      studentId: 'student-1',
    });

    expect(markCandidate).toHaveBeenCalled();
    expect(markCandidate.mock.calls[0][0].setup.subject).toBe('physics');
  });

  it('persists extract and mapping HITL artifacts via mid-stage callbacks', async () => {
    const updateMock = jest.fn().mockResolvedValue({});
    const prisma = {
      assignmentSubmission: {
        findUnique: jest.fn().mockImplementation(async (args: { select?: { gradingArtifacts?: boolean } }) => {
          if (args?.select?.gradingArtifacts) {
            return { gradingArtifacts: { rawAnswerSheetOcr: 'raw' } };
          }
          return {
            id: 'sub-artifacts',
            studentId: 'student-1',
            submittedAt: new Date('2026-07-08T10:00:00Z'),
            student: { id: 'student-1', name: 'Ankit' },
            answerCopies: [{
              blobKey: 'student-submissions/test.pdf',
              fileUrl: '/uploads/student-submissions/test.pdf',
              fileName: 'test.pdf',
              mimeType: 'application/pdf',
            }],
            assignment: {
              title: 'Algebra HW',
              gradingEnabled: true,
              autoReleaseGrades: false,
              gradingSetup: { questions: [] },
              classRoom: { gradeLevel: 'CLASS_8' },
              worksheetDraft: { questions: [], chapterLabel: 'Linear Equations' },
            },
          };
        }),
        update: updateMock,
      },
      assignmentQuestionGrade: {
        deleteMany: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(async (callback: (tx: typeof prisma) => Promise<void>) => callback(prisma)),
    } as unknown as PrismaService;

    const markCandidate = jest.fn().mockImplementation(async (_input, options) => {
      await options?.onOcrCaptured?.({
        text: 'raw ocr text',
        rawText: 'raw ocr text',
        latex: '',
        stems: [],
      });
      await options?.onExtractCaptured?.({
        cleanedOcr: 'cleaned ocr text',
        slices: { '1': 'slice text' },
        sliceHints: 'hint',
        items: [{
          questionNumber: '1',
          questionLabel: 'Q1',
          studentWork: 'x=3',
          studentAnswer: '3',
          hasStudentWork: true,
          confidence: 0.95,
        }],
        telemetry: { extractionPath: 'llm', sliceCoverage: 1, groundingFailures: 0 },
      });
      await options?.onMappingCaptured?.([{
        questionNumber: '1',
        matchedBy: 'number',
        hasStudentWork: true,
        noAttempt: false,
        studentWork: 'x=3',
        studentAnswer: '3',
        ocrSliceText: 'slice text',
      }]);
      return {
        totalAwarded: 1,
        totalPossible: 1,
        rawAnswerSheetOcr: 'raw ocr text',
        cleanedAnswerSheetOcr: 'cleaned ocr text',
        slices: { '1': 'slice text' },
        sliceHints: 'hint',
        extractedAnswers: [{
          questionNumber: '1',
          studentWork: 'x=3',
          studentAnswer: '3',
          hasStudentWork: true,
          confidence: 0.95,
        }],
        questionMapping: [{
          questionNumber: '1',
          matchedBy: 'number',
          hasStudentWork: true,
          noAttempt: false,
        }],
        items: [{
          questionNumber: '1',
          question: 'Solve',
          renderedPrompt: 'MARK PROMPT',
          extracted: {
            studentAnswer: '3',
            studentWork: 'x=3',
            hasStudentWork: true,
            extractionConfidence: 0.95,
          },
          marking: {
            awardedMarks: 1,
            totalMarks: 1,
            markingRationale: 'ok',
            overallFeedback: 'ok',
            strengths: [],
            conceptualWeaknesses: [],
            improvementFocus: '',
          },
        }],
      };
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        AssignmentGradingService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: StorageService,
          useValue: {
            resolveKey: jest.fn((key: string) => key),
            read: jest.fn().mockResolvedValue({
              buffer: Buffer.from('pdf'),
              key: 'student-submissions/test.pdf',
              contentType: 'application/pdf',
            }),
          },
        },
        { provide: CorrectorService, useValue: { markCandidate } },
        { provide: HomeworkCaptureService, useValue: { afterHomeworkGraded: jest.fn() } },
      ],
    }).compile();

    await moduleRef.get(AssignmentGradingService).gradeSubmission({
      submissionId: 'sub-artifacts',
      assignmentId: 'assignment-1',
      studentId: 'student-1',
    });

    const artifactUpdates = updateMock.mock.calls
      .map((call) => call[0]?.data?.gradingArtifacts)
      .filter(Boolean);
    expect(artifactUpdates.some((a: { cleanedAnswerSheetOcr?: string }) => a.cleanedAnswerSheetOcr === 'cleaned ocr text')).toBe(true);
    expect(artifactUpdates.some((a: { slices?: Record<string, string> }) => a.slices?.['1'] === 'slice text')).toBe(true);
    expect(artifactUpdates.some((a: { questionMapping?: unknown[] }) => Array.isArray(a.questionMapping) && a.questionMapping.length === 1)).toBe(true);

    const completed = updateMock.mock.calls.find(
      (call: [{ data?: { gradingStatus?: string } }]) =>
        call[0]?.data?.gradingStatus === AssignmentGradingStatus.COMPLETED,
    )?.[0];
    expect(completed.data.gradingArtifacts.markingPrompts?.[0]?.prompt).toBe('MARK PROMPT');
    expect(completed.data.gradingArtifacts.cleanedAnswerSheetOcr).toBe('cleaned ocr text');
    expect(completed.data.studentReport).toBeDefined();
  });

  it('strips null bytes from grade create and summary payloads before persist', async () => {
    const updateMock = jest.fn().mockResolvedValue({});
    const gradeCreate = jest.fn().mockResolvedValue({});
    const prisma = {
      assignmentSubmission: {
        findUnique: jest.fn().mockImplementation(async (args: { select?: { gradingArtifacts?: boolean } }) => {
          if (args?.select?.gradingArtifacts) {
            return { gradingArtifacts: null };
          }
          return {
            id: 'sub-nul',
            studentId: 'student-1',
            submittedAt: new Date('2026-07-08T10:00:00Z'),
            student: { id: 'student-1', name: 'Ankit' },
            answerCopies: [{
              blobKey: 'student-submissions/test.pdf',
              fileUrl: '/uploads/student-submissions/test.pdf',
              fileName: 'test.pdf',
              mimeType: 'application/pdf',
            }],
            assignment: {
              title: 'Algebra HW',
              gradingEnabled: true,
              autoReleaseGrades: false,
              gradingSetup: { questions: [] },
              classRoom: { gradeLevel: 'CLASS_8' },
              worksheetDraft: { questions: [], chapterLabel: 'Linear Equations' },
            },
          };
        }),
        update: updateMock,
      },
      assignmentQuestionGrade: {
        deleteMany: jest.fn().mockResolvedValue({}),
        create: gradeCreate,
      },
      $transaction: jest.fn(async (callback: (tx: typeof prisma) => Promise<void>) => callback(prisma)),
    } as unknown as PrismaService;

    const moduleRef = await Test.createTestingModule({
      providers: [
        AssignmentGradingService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: StorageService,
          useValue: {
            resolveKey: jest.fn((key: string) => key),
            read: jest.fn().mockResolvedValue({
              buffer: Buffer.from('pdf'),
              key: 'student-submissions/test.pdf',
              contentType: 'application/pdf',
            }),
          },
        },
        {
          provide: CorrectorService,
          useValue: {
            markCandidate: jest.fn().mockResolvedValue({
              totalAwarded: 1,
              totalPossible: 1,
              items: [{
                questionNumber: '1',
                question: 'Solve\u0000 x + 2 = 5',
                extracted: {
                  studentAnswer: '3\u0000',
                  studentWork: 'x = 3\u0000',
                  hasStudentWork: true,
                  extractionConfidence: 0.9,
                },
                marking: {
                  awardedMarks: 1,
                  totalMarks: 1,
                  markingRationale: 'OK\u0000',
                  overallFeedback: 'Good',
                  strengths: [],
                  conceptualWeaknesses: [],
                  improvementFocus: '',
                },
              }],
            }),
          },
        },
        { provide: HomeworkCaptureService, useValue: { afterHomeworkGraded: jest.fn() } },
      ],
    }).compile();

    await moduleRef.get(AssignmentGradingService).gradeSubmission({
      submissionId: 'sub-nul',
      assignmentId: 'assignment-1',
      studentId: 'student-1',
    });

    const createData = gradeCreate.mock.calls[0]?.[0]?.data;
    expect(createData.prompt).toBe('Solve x + 2 = 5');
    expect(createData.extractedAnswer).toBe('3');
    expect(createData.studentWork).toBe('x = 3');
    expect(createData.marking.markingRationale).toBe('OK');
    expect(JSON.stringify(createData)).not.toContain('\u0000');

    const completedUpdate = updateMock.mock.calls.find(
      (call: [{ data?: { gradingStatus?: string } }]) =>
        call[0]?.data?.gradingStatus === AssignmentGradingStatus.COMPLETED,
    )?.[0];
    expect(JSON.stringify(completedUpdate.data.gradingSummary)).not.toContain('\u0000');
    expect(JSON.stringify(completedUpdate.data.studentReport)).not.toContain('\u0000');
  });

  it('keeps paper-figure captions off OCR stems and on the markCandidate setup', async () => {
    const caption =
      'The figure shows one broken polyline made of four connected line segments.';
    const stem = 'Name the line segments in Figure.';
    const markCandidate = jest.fn().mockResolvedValue({
      totalAwarded: 1,
      totalPossible: 1,
      items: [{
        questionNumber: '4',
        question: stem,
        extracted: {
          studentAnswer: 'MP, PQ',
          studentWork: 'MP, PQ',
          hasStudentWork: true,
          extractionConfidence: 0.9,
        },
        marking: {
          awardedMarks: 1,
          totalMarks: 1,
          markingRationale: 'OK',
          overallFeedback: 'Good',
          strengths: [],
          conceptualWeaknesses: [],
          improvementFocus: '',
        },
      }],
    });
    const updateMock = jest.fn().mockResolvedValue({});
    const prisma = {
      assignmentSubmission: {
        findUnique: jest.fn().mockImplementation(async (args: { select?: { gradingArtifacts?: boolean } }) => {
          if (args?.select?.gradingArtifacts) {
            return { gradingArtifacts: null };
          }
          return {
            id: 'sub-caption',
            studentId: 'student-1',
            submittedAt: new Date('2026-07-08T10:00:00Z'),
            student: { id: 'student-1', name: 'Ankit' },
            answerCopies: [{
              blobKey: 'student-submissions/test.pdf',
              fileUrl: '/uploads/student-submissions/test.pdf',
              fileName: 'test.pdf',
              mimeType: 'application/pdf',
            }],
            assignment: {
              id: 'assignment-1',
              title: 'Geometry HW',
              gradingEnabled: true,
              autoReleaseGrades: false,
              gradingSetup: {
                questions: [{
                  questionNumber: '4',
                  questionLabel: 'Q4',
                  question: stem,
                  confidence: 1,
                }],
                marks: [{ questionNumber: '4', maxMarks: 1 }],
              },
              classRoom: { gradeLevel: 'CLASS_6' },
              worksheetDraft: {
                id: 'ws-1',
                questions: [{
                  id: 'wq4',
                  position: 3,
                  prompt: stem,
                  answer: null,
                  marks: 1,
                  metadata: {
                    originalQuestionNumber: '4',
                    diagramTextStatus: 'ready',
                    diagramText: caption,
                    diagramImageUrls: ['diagrams/q4.png'],
                  },
                  solution: {
                    steps: [{ id: 's1', text: 'LM, MP' }],
                    finalAnswer: 'LM, MP',
                  },
                }],
              },
            },
          };
        }),
        update: updateMock,
      },
      assignmentQuestionGrade: {
        deleteMany: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(async (callback: (tx: typeof prisma) => Promise<void>) => callback(prisma)),
    } as unknown as PrismaService;

    const storageRead = jest.fn().mockImplementation(async (key: string) => {
      if (String(key).includes('diagrams/q4')) {
        return { buffer: Buffer.from('png'), key, contentType: 'image/png' };
      }
      return {
        buffer: Buffer.from('pdf'),
        key: 'student-submissions/test.pdf',
        contentType: 'application/pdf',
      };
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        AssignmentGradingService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: StorageService,
          useValue: {
            resolveKey: jest.fn((key: string) => key),
            read: storageRead,
          },
        },
        { provide: CorrectorService, useValue: { markCandidate } },
        { provide: HomeworkCaptureService, useValue: { afterHomeworkGraded: jest.fn() } },
      ],
    }).compile();

    await moduleRef.get(AssignmentGradingService).gradeSubmission({
      submissionId: 'sub-caption',
      assignmentId: 'assignment-1',
      studentId: 'student-1',
    });

    expect(markCandidate).toHaveBeenCalled();
    const setup = markCandidate.mock.calls[0][0].setup;
    expect(setup.questions[0].question).toBe(stem);
    expect(setup.questions[0].question).not.toContain('broken polyline');
    expect(setup.questions[0].diagramCaption).toBe(caption);
    expect(setup.questions[0].referenceImages).toEqual([
      { mimeType: 'image/png', dataBase64: Buffer.from('png').toString('base64') },
    ]);
  });

  it('retries incomplete solve and marks solutionsStatus ready', async () => {
    const question = {
      id: 'wq1',
      position: 0,
      prompt: 'Solve x + 2 = 5',
      answer: null,
      marks: 1,
      metadata: null,
      solution: null as unknown,
    };
    const assignmentUpdate = jest.fn().mockResolvedValue({});
    const questionUpdate = jest.fn().mockImplementation(async ({ data }: { data: { solution: unknown } }) => {
      question.solution = data.solution;
      return {};
    });

    const prisma = {
      classAssignment: {
        findUnique: jest.fn().mockImplementation(async (args: { select?: { gradingSetup?: boolean } }) => {
          if (args?.select?.gradingSetup) {
            return { gradingSetup: { questions: [], marks: [], solutionsStatus: 'pending' } };
          }
          return {
            classRoom: { gradeLevel: 'CLASS_8' },
            worksheetDraft: { questions: [question] },
          };
        }),
        update: assignmentUpdate,
      },
      worksheetQuestion: {
        update: questionUpdate,
      },
    } as unknown as PrismaService;

    const solveQuestions = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          questionNumber: '1',
          steps: [{ id: 's1', text: 'Subtract 2.' }, { id: 's2', text: 'x = 3' }],
          finalAnswer: '3',
          keyIdea: 'Isolate x',
        },
      ]);

    const moduleRef = await Test.createTestingModule({
      providers: [
        AssignmentGradingService,
        { provide: PrismaService, useValue: prisma },
        { provide: StorageService, useValue: {} },
        { provide: CorrectorService, useValue: { solveQuestions } },
        { provide: HomeworkCaptureService, useValue: { afterHomeworkGraded: jest.fn() } },
      ],
    }).compile();

    const service = moduleRef.get(AssignmentGradingService);
    await service.solveAssignmentQuestions('a1');

    expect(solveQuestions).toHaveBeenCalledTimes(2);
    expect(solveQuestions.mock.calls[0][0].classLevel).toBe(8);
    expect(questionUpdate).toHaveBeenCalled();
    const readyUpdate = assignmentUpdate.mock.calls.at(-1)?.[0];
    expect(readyUpdate.data.gradingSetup.solutionsStatus).toBe('ready');
    expect(readyUpdate.data.gradingSetup.solutionsStoredAt).toBeTruthy();
  });

  it('sends assembled Q4 options and Q10 (a)(b)(c) in the solve payload', async () => {
    const q4 = {
      id: 'wq4',
      position: 3,
      prompt: 'A number is called a supercell when:',
      answer: null,
      marks: 1,
      kind: 'MCQ',
      options: {
        choices: [
          { key: 'A', text: 'it is greater than all its neighbours' },
          { key: 'B', text: 'it is smaller than all its neighbours' },
          { key: 'C', text: 'it is equal to the sum of its neighbours' },
          { key: 'D', text: 'it is a prime number' },
        ],
      },
      metadata: { originalQuestionNumber: '4' },
      solution: null as unknown,
    };
    const q10 = {
      id: 'wq10',
      position: 9,
      prompt: [
        'Use the digits 3, 5, 7, 9 only once.',
        '(a) Make the largest number',
        '(b) Make the smallest number',
        '(c) Find the difference of the two numbers',
      ].join('\n'),
      answer: null,
      marks: 3,
      kind: 'SHORT_ANSWER',
      options: null,
      metadata: { originalQuestionNumber: '10' },
      solution: null as unknown,
    };

    const prisma = {
      classAssignment: {
        findUnique: jest.fn().mockImplementation(async (args: { select?: { gradingSetup?: boolean } }) => {
          if (args?.select?.gradingSetup) {
            return { gradingSetup: { questions: [], marks: [], solutionsStatus: 'pending' } };
          }
          return {
            classRoom: { gradeLevel: 'CLASS_6' },
            worksheetDraft: { questions: [q4, q10] },
          };
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      worksheetQuestion: {
        update: jest.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const solveQuestions = jest.fn().mockResolvedValue([
      {
        questionNumber: '4',
        steps: [{ id: 's1', text: 'A supercell is greater than its neighbours.' }],
        finalAnswer: '(A) it is greater than all its neighbours',
        keyIdea: 'Compare with neighbours',
      },
      {
        questionNumber: '10',
        steps: [{ id: 's1', text: 'Largest 9753, smallest 3579, difference 6174.' }],
        finalAnswer: '(a) 9753; (b) 3579; (c) 6174',
        keyIdea: 'Place value',
      },
    ]);

    const moduleRef = await Test.createTestingModule({
      providers: [
        AssignmentGradingService,
        { provide: PrismaService, useValue: prisma },
        { provide: StorageService, useValue: {} },
        { provide: CorrectorService, useValue: { solveQuestions } },
        { provide: HomeworkCaptureService, useValue: { afterHomeworkGraded: jest.fn() } },
      ],
    }).compile();

    await moduleRef.get(AssignmentGradingService).solveAssignmentQuestions('a1');

    expect(solveQuestions).toHaveBeenCalledTimes(1);
    const payload = solveQuestions.mock.calls[0][0] as {
      questions: Array<{ questionNumber: string; question: string }>;
    };
    const q4Text = payload.questions.find((item) => item.questionNumber === '4')?.question ?? '';
    const q10Text = payload.questions.find((item) => item.questionNumber === '10')?.question ?? '';
    expect(q4Text).toContain('(A) it is greater than all its neighbours');
    expect(q4Text).toContain('(B) it is smaller than all its neighbours');
    expect(q4Text).toContain('(C) it is equal to the sum of its neighbours');
    expect(q4Text).toContain('(D) it is a prime number');
    expect(q10Text).toContain('(a) Make the largest number');
    expect(q10Text).toContain('(b) Make the smallest number');
    expect(q10Text).toContain('(c) Find the difference of the two numbers');
  });
});
