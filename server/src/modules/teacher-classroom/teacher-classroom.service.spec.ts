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
});
