import { ForbiddenException, Injectable } from '@nestjs/common';
import { AssignmentStatus, ClassEnrollmentStatus } from '@prisma/client';
import type { GradingSummary } from '../assignment-grading/grading-summary.builder';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { TeacherClassroomService } from '../teacher-classroom/teacher-classroom.service';
import {
  aggregateClassWeakConcepts,
  countConceptsAtRisk,
  countVeryWeakConcepts,
  groupConceptsByBand,
  overallMasteryPct,
} from './helpers/concept-aggregation.helper';
import {
  averagePct,
  buildStudentSummary,
  computeTrend,
  scorePct,
} from './helpers/student-status.helper';
import { buildTimelinePoints, buildTimelineWeeks } from './helpers/timeline-builder.helper';
import type {
  ClassAnalyticsOverview,
  RecommendedAction,
  StudentAnalyticsDetail,
  StudentRosterRow,
  StudentTimeline,
} from './teacher-analytics.types';

const SUBMITTED_STATUSES = new Set(['SUBMITTED', 'GRADED']);
const FOUR_WEEKS_MS = 28 * 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

type MasteryRow = {
  userId: string;
  conceptId: string;
  masteryScore: number;
  trend: string;
  evidenceCount: number;
  concept: { id: string; code: string; name: string };
};

@Injectable()
export class TeacherAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly classroom: TeacherClassroomService,
  ) {}

  async getOverview(userId: string, classId: string): Promise<ClassAnalyticsOverview> {
    const ctx = await this.loadClassContext(userId, classId);
    const rosterSummaries = ctx.studentIds.map((studentId) =>
      this.buildSummaryForStudent(studentId, ctx),
    );

    const needingAttention = rosterSummaries.filter(
      (row) => row.studentStatus === 'AT_RISK' || row.studentStatus === 'NEEDS_SUPPORT',
    ).length;

    const priorityStudents = ctx.enrollments
      .map((enrollment, index) => ({
        studentId: enrollment.student.id,
        name: enrollment.student.name,
        email: enrollment.student.email,
        ...rosterSummaries[index],
      }))
      .filter(
        (row) => row.studentStatus === 'AT_RISK' || row.studentStatus === 'NEEDS_SUPPORT',
      )
      .slice(0, 5);

    const classAssignmentAveragePct = averagePct(
      rosterSummaries.map((row) => row.assignmentAveragePct),
    );

    const recentAssignments = ctx.assignments.slice(0, 3).map((assignment) => {
      const subs = ctx.submissions.filter((s) => s.assignmentId === assignment.id);
      const submitted = subs.filter((s) => SUBMITTED_STATUSES.has(s.status));
      const scores = submitted
        .map((s) => scorePct(s.marksScored, s.maxMarks ?? assignment.totalMarks))
        .filter((v): v is number => v != null);

      return {
        assignmentId: assignment.id,
        title: assignment.title,
        submittedCount: submitted.length,
        totalStudents: ctx.studentIds.length,
        classAveragePct: averagePct(scores),
        dueAt: assignment.dueAt?.toISOString() ?? null,
      };
    });

    return {
      kpis: {
        studentsNeedingAttention: needingAttention,
        classAssignmentAveragePct,
        syllabusProgressPct: ctx.classRoom.syllabusProgress ?? null,
        pendingSubmissions: rosterSummaries.reduce((sum, row) => sum + row.pendingSubmissions, 0),
      },
      priorityStudents,
      classWeakConcepts: aggregateClassWeakConcepts(ctx.mastery, ctx.studentIds.length),
      recentAssignments,
    };
  }

  async getStudentRoster(userId: string, classId: string): Promise<StudentRosterRow[]> {
    const ctx = await this.loadClassContext(userId, classId);

    return ctx.enrollments.map((enrollment) => ({
      id: enrollment.student.id,
      name: enrollment.student.name,
      email: enrollment.student.email,
      gradeLevel: enrollment.student.gradeLevel,
      summary: this.buildSummaryForStudent(enrollment.student.id, ctx),
    }));
  }

  async getStudentDetail(
    userId: string,
    classId: string,
    studentId: string,
  ): Promise<StudentAnalyticsDetail> {
    await this.classroom.getAccessibleClass(userId, classId);
    await this.assertStudentInClass(classId, studentId);

    const ctx = await this.loadClassContext(userId, classId);
    const student = ctx.enrollments.find((row) => row.student.id === studentId)?.student;
    if (!student) throw new Error('Student not found in class');

    const mastery = ctx.mastery.filter((row) => row.userId === studentId);
    const summary = this.buildSummaryForStudent(studentId, ctx);
    const weeklyReport = ctx.weeklyReports.find((row) => row.userId === studentId);
    const errorPatterns = ctx.errorPatterns.filter((row) => row.userId === studentId);
    const studentSubmissions = ctx.submissions.filter((row) => row.studentId === studentId);
    const studentAssessments = ctx.assessmentResults.filter((row) => row.userId === studentId);
    const studentAttempts = ctx.attempts.filter((row) => row.userId === studentId);

    const concepts = groupConceptsByBand(mastery);
    const narrative = this.buildNarrative(
      weeklyReport?.teacherSummary ?? null,
      summary,
      concepts.needsWork,
      errorPatterns,
    );

    const assignmentCount = studentSubmissions.filter((s) =>
      SUBMITTED_STATUSES.has(s.status),
    ).length;
    const practiceCount = studentAttempts.length;
    const dataFootnote = `Based on ${assignmentCount} assignment${assignmentCount === 1 ? '' : 's'} and ${practiceCount} practice session${practiceCount === 1 ? '' : 's'} in this class.`;

    return {
      student: {
        id: student.id,
        name: student.name,
        email: student.email,
        gradeLevel: student.gradeLevel,
      },
      summary,
      narrative,
      dataFootnote,
      recommendedActions: this.buildRecommendations(
        classId,
        studentId,
        summary,
        concepts.needsWork,
        errorPatterns,
        studentSubmissions,
        ctx.assignments,
      ),
      concepts,
      errorPatterns: errorPatterns.map((pattern) => ({
        errorCode: pattern.errorCode,
        frequency: pattern.frequency,
        recentFrequency: pattern.recentFrequency,
        severity: pattern.severity,
        llmSummary: pattern.llmSummary,
        concept: pattern.concept,
      })),
      assignments: studentSubmissions.map((submission) => {
        const gradingSummary = submission.gradingSummary as GradingSummary | null;
        return {
          submissionId: submission.id,
          assignmentId: submission.assignmentId,
          title: submission.assignment.title,
          dueAt: submission.assignment.dueAt?.toISOString() ?? null,
          status: submission.status,
          gradingStatus: submission.gradingStatus,
          submittedAt: submission.submittedAt?.toISOString() ?? null,
          gradedAt: submission.gradedAt?.toISOString() ?? null,
          marksScored: submission.marksScored,
          maxMarks: submission.maxMarks ?? submission.assignment.totalMarks,
          gradingSummary:
            gradingSummary && 'verdict' in gradingSummary ? gradingSummary : null,
          hasFullReport: Boolean(submission.studentReport || submission.marksScored != null),
        };
      }),
      assessments: studentAssessments.slice(0, 20).map((result) => ({
        sessionId: result.sessionId,
        title: result.session.title,
        assessmentType: result.session.assessmentType,
        score: result.score,
        maxScore: result.maxScore,
        accuracyPct: result.accuracyPct,
        gradedAt: result.gradedAt.toISOString(),
      })),
      practiceAttempts: studentAttempts.slice(0, 10).map((attempt) => ({
        attemptId: attempt.id,
        source: attempt.problem?.source ?? 'Practice',
        isCorrect: attempt.isCorrect,
        durationSec: attempt.durationSec,
        errorCodes: attempt.errorCodes,
        createdAt: attempt.createdAt.toISOString(),
      })),
    };
  }

  async getStudentTimeline(
    userId: string,
    classId: string,
    studentId: string,
    weeks = 8,
  ): Promise<StudentTimeline> {
    await this.classroom.getAccessibleClass(userId, classId);
    await this.assertStudentInClass(classId, studentId);

    const boundedWeeks = Math.min(Math.max(weeks, 4), 12);
    const ctx = await this.loadClassContext(userId, classId);

    const studentSubmissions = ctx.submissions.filter(
      (row) => row.studentId === studentId && SUBMITTED_STATUSES.has(row.status),
    );
    const studentAttempts = ctx.attempts.filter((row) => row.userId === studentId);

    const assignmentScores = studentSubmissions
      .filter((row) => row.submittedAt)
      .map((row) => ({
        date: row.submittedAt!,
        pct: scorePct(row.marksScored, row.maxMarks ?? row.assignment.totalMarks) ?? 0,
      }));

    const practiceByDay = new Map<string, { correct: number; total: number }>();
    for (const attempt of studentAttempts) {
      const key = attempt.createdAt.toISOString().slice(0, 10);
      const bucket = practiceByDay.get(key) ?? { correct: 0, total: 0 };
      bucket.total += 1;
      if (attempt.isCorrect) bucket.correct += 1;
      practiceByDay.set(key, bucket);
    }

    const practiceScores = [...practiceByDay.entries()].map(([day, stats]) => ({
      date: new Date(day),
      pct: (stats.correct / stats.total) * 100,
    }));

    const weekStarts = buildTimelineWeeks(boundedWeeks);
    return {
      weeks: boundedWeeks,
      points: buildTimelinePoints(weekStarts, assignmentScores, practiceScores),
    };
  }

  private async loadClassContext(userId: string, classId: string) {
    const classRoom = await this.classroom.getAccessibleClass(userId, classId);
    const now = new Date();
    const fourWeeksAgo = new Date(now.getTime() - FOUR_WEEKS_MS);
    const twelveWeeksAgo = new Date(now.getTime() - 12 * SEVEN_DAYS_MS);

    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { classId, status: ClassEnrollmentStatus.ACTIVE },
      orderBy: { joinedAt: 'desc' },
      include: {
        student: {
          select: { id: true, name: true, email: true, gradeLevel: true },
        },
      },
    });

    const studentIds = enrollments.map((row) => row.studentId);

    const [
      assignments,
      submissions,
      mastery,
      errorPatterns,
      weeklyReports,
      studySessions,
      assessmentResults,
      attempts,
    ] = await Promise.all([
      this.prisma.classAssignment.findMany({
        where: {
          classId,
          status: { not: AssignmentStatus.DRAFT },
        },
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          title: true,
          dueAt: true,
          totalMarks: true,
          publishedAt: true,
          status: true,
        },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: { assignment: { classId } },
        include: {
          assignment: {
            select: { id: true, title: true, dueAt: true, totalMarks: true },
          },
        },
      }),
      studentIds.length
        ? this.prisma.masteryTrajectory.findMany({
            where: { userId: { in: studentIds } },
            include: { concept: { select: { id: true, code: true, name: true } } },
          })
        : Promise.resolve([]),
      studentIds.length
        ? this.prisma.errorPatternProfile.findMany({
            where: { userId: { in: studentIds }, status: 'ACTIVE' },
            orderBy: [{ recentFrequency: 'desc' }, { frequency: 'desc' }],
            include: { concept: { select: { id: true, code: true, name: true } } },
          })
        : Promise.resolve([]),
      studentIds.length
        ? this.prisma.weeklyReport.findMany({
            where: { userId: { in: studentIds } },
            orderBy: { weekStart: 'desc' },
          })
        : Promise.resolve([]),
      studentIds.length
        ? this.prisma.studySession.findMany({
            where: {
              userId: { in: studentIds },
              startedAt: { gte: twelveWeeksAgo },
            },
            select: { userId: true, startedAt: true, endedAt: true },
          })
        : Promise.resolve([]),
      studentIds.length
        ? this.prisma.assessmentResult.findMany({
            where: { userId: { in: studentIds } },
            include: {
              session: { select: { title: true, assessmentType: true } },
            },
            orderBy: { gradedAt: 'desc' },
          })
        : Promise.resolve([]),
      studentIds.length
        ? this.prisma.attempt.findMany({
            where: {
              userId: { in: studentIds },
              OR: [
                {
                  assignmentSubmission: {
                    assignment: { classId },
                  },
                },
                { createdAt: { gte: twelveWeeksAgo } },
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 500,
            include: { problem: { select: { source: true } } },
          })
        : Promise.resolve([]),
    ]);

    return {
      classRoom,
      enrollments,
      studentIds,
      assignments,
      submissions,
      mastery: mastery as MasteryRow[],
      errorPatterns,
      weeklyReports,
      studySessions,
      assessmentResults,
      attempts,
      fourWeeksAgo,
    };
  }

  private buildSummaryForStudent(
    studentId: string,
    ctx: Awaited<ReturnType<TeacherAnalyticsService['loadClassContext']>>,
  ) {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - SEVEN_DAYS_MS);
    const fourteenDaysAgo = new Date(now.getTime() - 2 * SEVEN_DAYS_MS);

    const studentMastery = ctx.mastery.filter((row) => row.userId === studentId);
    const studentSubmissions = ctx.submissions.filter((row) => row.studentId === studentId);
    const studentAttempts = ctx.attempts.filter((row) => row.userId === studentId);
    const studentSessions = ctx.studySessions.filter((row) => row.userId === studentId);

    const publishedAssignments = ctx.assignments.filter(
      (a) => a.publishedAt && a.publishedAt <= now,
    );

    const missingOrOverdue = publishedAssignments.filter((assignment) => {
      const submission = studentSubmissions.find((s) => s.assignmentId === assignment.id);
      if (submission && SUBMITTED_STATUSES.has(submission.status)) return false;
      if (assignment.dueAt && assignment.dueAt < now) return true;
      return false;
    }).length;

    const pendingSubmissions = publishedAssignments.filter((assignment) => {
      const submission = studentSubmissions.find((s) => s.assignmentId === assignment.id);
      return !submission || !SUBMITTED_STATUSES.has(submission.status);
    }).length;

    const recentSubmissionScores = studentSubmissions
      .filter(
        (row) =>
          SUBMITTED_STATUSES.has(row.status) &&
          row.submittedAt &&
          row.submittedAt >= ctx.fourWeeksAgo,
      )
      .map((row) => scorePct(row.marksScored, row.maxMarks ?? row.assignment.totalMarks));

    const assignmentAveragePct = averagePct(recentSubmissionScores);

    const correctAttempts = studentAttempts.filter((row) => row.isCorrect).length;
    const practiceAccuracyPct =
      studentAttempts.length > 0 ? (correctAttempts / studentAttempts.length) * 100 : null;

    const recentPractice = studentAttempts.filter((row) => row.createdAt >= sevenDaysAgo);
    const priorPractice = studentAttempts.filter(
      (row) => row.createdAt >= fourteenDaysAgo && row.createdAt < sevenDaysAgo,
    );

    const recentPracticePct = recentPractice.length
      ? (recentPractice.filter((row) => row.isCorrect).length / recentPractice.length) * 100
      : null;
    const priorPracticePct = priorPractice.length
      ? (priorPractice.filter((row) => row.isCorrect).length / priorPractice.length) * 100
      : null;

    const recentAssignmentScores = studentSubmissions
      .filter(
        (row) =>
          SUBMITTED_STATUSES.has(row.status) &&
          row.submittedAt &&
          row.submittedAt >= sevenDaysAgo,
      )
      .map((row) => scorePct(row.marksScored, row.maxMarks ?? row.assignment.totalMarks))
      .filter((v): v is number => v != null);

    const priorAssignmentScores = studentSubmissions
      .filter(
        (row) =>
          SUBMITTED_STATUSES.has(row.status) &&
          row.submittedAt &&
          row.submittedAt >= fourteenDaysAgo &&
          row.submittedAt < sevenDaysAgo,
      )
      .map((row) => scorePct(row.marksScored, row.maxMarks ?? row.assignment.totalMarks))
      .filter((v): v is number => v != null);

    const trend = computeTrend(
      [...recentAssignmentScores, ...(recentPracticePct != null ? [recentPracticePct] : [])],
      [...priorAssignmentScores, ...(priorPracticePct != null ? [priorPracticePct] : [])],
    );

    const lastActiveCandidates = [
      ...studentSubmissions
        .filter((row) => row.submittedAt)
        .map((row) => row.submittedAt!),
      ...studentAttempts.map((row) => row.createdAt),
      ...studentSessions.map((row) => row.endedAt ?? row.startedAt),
    ].sort((a, b) => b.getTime() - a.getTime());

    return buildStudentSummary({
      missingOrOverdueCount: missingOrOverdue,
      assignmentAveragePct,
      veryWeakConceptCount: countVeryWeakConcepts(studentMastery),
      trend,
      practiceAccuracyPct,
      overallMasteryPct: overallMasteryPct(studentMastery),
      lastActiveAt: lastActiveCandidates[0] ?? null,
      conceptsAtRisk: countConceptsAtRisk(studentMastery),
      pendingSubmissions,
    });
  }

  private buildNarrative(
    teacherSummary: string | null,
    summary: ReturnType<TeacherAnalyticsService['buildSummaryForStudent']>,
    weakConcepts: Array<{ name: string; masteryScore: number }>,
    errorPatterns: Array<{ llmSummary: string | null; concept: { name: string } }>,
  ): string {
    if (teacherSummary?.trim()) return teacherSummary.trim();

    const parts: string[] = [];

    if (summary.studentStatus === 'AT_RISK' || summary.studentStatus === 'NEEDS_SUPPORT') {
      parts.push(`${summary.statusReason}.`);
    } else if (summary.assignmentAveragePct != null && summary.assignmentAveragePct >= 70) {
      parts.push(
        `Performing well with an assignment average of ${Math.round(summary.assignmentAveragePct)}%.`,
      );
    } else {
      parts.push('Making steady progress in this class.');
    }

    if (weakConcepts.length > 0) {
      const top = weakConcepts.slice(0, 2).map((c) => c.name).join(' and ');
      parts.push(`Focus areas include ${top}.`);
    }

    if (errorPatterns.length > 0 && errorPatterns[0].llmSummary) {
      parts.push(errorPatterns[0].llmSummary);
    }

    return parts.join(' ').slice(0, 500);
  }

  private buildRecommendations(
    classId: string,
    studentId: string,
    summary: ReturnType<TeacherAnalyticsService['buildSummaryForStudent']>,
    weakConcepts: Array<{ name: string; masteryScore: number; conceptId: string }>,
    errorPatterns: Array<{ concept: { name: string }; errorCode: string; severity: string }>,
    submissions: Array<{
      id: string;
      assignmentId: string;
      status: string;
      marksScored: number | null;
      maxMarks: number | null;
      submittedAt: Date | null;
      gradingSummary: unknown;
      assignment: { title: string; dueAt: Date | null; totalMarks: number | null };
    }>,
    assignments: Array<{ id: string; title: string; dueAt: Date | null }>,
  ): RecommendedAction[] {
    const actions: RecommendedAction[] = [];
    const now = new Date();

    const overdue = assignments.filter((assignment) => {
      if (!assignment.dueAt || assignment.dueAt >= now) return false;
      const submission = submissions.find((s) => s.assignmentId === assignment.id);
      return !submission || !SUBMITTED_STATUSES.has(submission.status);
    });

    if (overdue.length > 0) {
      const assignment = overdue[0];
      const daysOverdue = Math.floor(
        (now.getTime() - (assignment.dueAt?.getTime() ?? now.getTime())) / (24 * 60 * 60 * 1000),
      );
      actions.push({
        priority: 1,
        label: `Follow up: ${assignment.title}`,
        reason: `Not submitted — due ${daysOverdue} day${daysOverdue === 1 ? '' : 's'} ago`,
        actionType: 'FOLLOW_UP',
      });
    }

    const weakest = weakConcepts.sort((a, b) => a.masteryScore - b.masteryScore)[0];
    if (weakest && weakest.masteryScore < 60) {
      const pattern = errorPatterns.find((p) => p.concept.name === weakest.name);
      actions.push({
        priority: actions.length >= 3 ? 3 : (actions.length + 1) as 1 | 2 | 3,
        label: `Reteach: ${weakest.name}`,
        reason: pattern
          ? `Mastery ${Math.round(weakest.masteryScore)}% — recurring ${pattern.errorCode.toLowerCase().replace(/_/g, ' ')} errors`
          : `Mastery ${Math.round(weakest.masteryScore)}% — needs targeted practice`,
        actionType: 'RETEACH',
      });
    }

    const lowScoreSubmission = submissions
      .filter((row) => SUBMITTED_STATUSES.has(row.status))
      .map((row) => ({
        row,
        pct: scorePct(row.marksScored, row.maxMarks ?? row.assignment.totalMarks),
      }))
      .filter((entry) => entry.pct != null && entry.pct < 60)
      .sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0))[0];

    if (lowScoreSubmission && actions.length < 3) {
      const gradingSummary = lowScoreSubmission.row.gradingSummary as GradingSummary | null;
      const gapCount = gradingSummary?.priorityGap ? 1 : 0;
      actions.push({
        priority: (actions.length + 1) as 1 | 2 | 3,
        label: `Review grading: ${lowScoreSubmission.row.assignment.title}`,
        reason:
          gapCount > 0
            ? `Scored ${Math.round(lowScoreSubmission.pct!)}% — ${gapCount} priority gap${gapCount === 1 ? '' : 's'}`
            : `Scored ${Math.round(lowScoreSubmission.pct!)}% — review AI feedback`,
        actionType: 'REVIEW_GRADING',
        href: `/app/teacher/classes/${classId}/assignments/${lowScoreSubmission.row.assignmentId}/grading`,
      });
    }

    if (actions.length === 0 && summary.pendingSubmissions > 0) {
      actions.push({
        priority: 1,
        label: 'Check pending submissions',
        reason: `${summary.pendingSubmissions} assignment${summary.pendingSubmissions === 1 ? '' : 's'} not yet submitted`,
        actionType: 'FOLLOW_UP',
      });
    }

    return actions.slice(0, 3).map((action, index) => ({
      ...action,
      priority: (index + 1) as 1 | 2 | 3,
    }));
  }

  private async assertStudentInClass(classId: string, studentId: string) {
    const enrollment = await this.prisma.classEnrollment.findUnique({
      where: { classId_studentId: { classId, studentId } },
      select: { status: true },
    });
    if (!enrollment || enrollment.status !== ClassEnrollmentStatus.ACTIVE) {
      throw new ForbiddenException('Student is not enrolled in this class');
    }
  }
}
