import { ForbiddenException } from '@nestjs/common';
import { TeacherAnalyticsService } from './teacher-analytics.service';
import { computeStatusScore, scoreToStatus } from './helpers/student-status.helper';

describe('TeacherAnalyticsService', () => {
  const classroom = {
    getAccessibleClass: jest.fn(),
  };

  const createService = (prisma: Record<string, unknown>) =>
    new TeacherAnalyticsService(prisma as any, classroom as any);

  beforeEach(() => {
    jest.clearAllMocks();
    classroom.getAccessibleClass.mockResolvedValue({
      id: 'class-1',
      teacherId: 'teacher-1',
      syllabusProgress: 42,
    });
  });

  it('maps low scores to AT_RISK status', () => {
    expect(scoreToStatus(computeStatusScore({
      missingOrOverdueCount: 2,
      assignmentAveragePct: 40,
      veryWeakConceptCount: 2,
      trend: 'DECLINING',
    }))).toBe('AT_RISK');
  });

  it('maps strong performance to EXCELLING status', () => {
    expect(scoreToStatus(computeStatusScore({
      missingOrOverdueCount: 0,
      assignmentAveragePct: 90,
      veryWeakConceptCount: 0,
      trend: 'IMPROVING',
    }))).toBe('EXCELLING');
  });

  it('returns class overview with priority students', async () => {
    const now = new Date('2026-06-20T10:00:00.000Z');
    const prisma = {
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([
          {
            studentId: 'student-1',
            student: { id: 'student-1', name: 'Asha', email: 'asha@example.com', gradeLevel: 'CLASS_10' },
          },
          {
            studentId: 'student-2',
            student: { id: 'student-2', name: 'Ravi', email: 'ravi@example.com', gradeLevel: 'CLASS_10' },
          },
        ]),
      },
      classAssignment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'assignment-1',
            title: 'Linear Equations',
            dueAt: now,
            totalMarks: 10,
            publishedAt: now,
            status: 'PUBLISHED',
          },
        ]),
      },
      assignmentSubmission: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sub-1',
            studentId: 'student-1',
            assignmentId: 'assignment-1',
            status: 'GRADED',
            marksScored: 3,
            maxMarks: 10,
            submittedAt: now,
            gradedAt: now,
            gradingStatus: 'COMPLETED',
            gradingSummary: null,
            studentReport: null,
            assignment: { id: 'assignment-1', title: 'Linear Equations', dueAt: now, totalMarks: 10 },
          },
        ]),
      },
      masteryTrajectory: {
        findMany: jest.fn().mockResolvedValue([
          {
            userId: 'student-1',
            conceptId: 'concept-1',
            masteryScore: 25,
            trend: 'DOWN',
            evidenceCount: 4,
            concept: { id: 'concept-1', code: 'ALG-01', name: 'Linear equations' },
          },
          {
            userId: 'student-2',
            conceptId: 'concept-1',
            masteryScore: 85,
            trend: 'UP',
            evidenceCount: 8,
            concept: { id: 'concept-1', code: 'ALG-01', name: 'Linear equations' },
          },
        ]),
      },
      errorPatternProfile: { findMany: jest.fn().mockResolvedValue([]) },
      weeklyReport: { findMany: jest.fn().mockResolvedValue([]) },
      studySession: { findMany: jest.fn().mockResolvedValue([]) },
      assessmentResult: { findMany: jest.fn().mockResolvedValue([]) },
      attempt: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const service = createService(prisma);
    const overview = await service.getOverview('teacher-1', 'class-1');

    expect(overview.kpis.syllabusProgressPct).toBe(42);
    expect(overview.priorityStudents.length).toBeGreaterThan(0);
    expect(overview.priorityStudents[0].name).toBe('Asha');
    expect(overview.recentAssignments).toHaveLength(1);
  });

  it('rejects analytics for unenrolled students', async () => {
    const prisma = {
      classEnrollment: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    };
    const service = createService(prisma);

    await expect(
      service.getStudentDetail('teacher-1', 'class-1', 'student-9'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
