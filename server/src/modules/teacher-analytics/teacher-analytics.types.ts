import type { GradingSummary } from '../assignment-grading/grading-summary.builder';

export type StudentStatus = 'AT_RISK' | 'NEEDS_SUPPORT' | 'ON_TRACK' | 'EXCELLING';
export type TrendDirection = 'IMPROVING' | 'STABLE' | 'DECLINING';
export type ActionType = 'RETEACH' | 'FOLLOW_UP' | 'REVIEW_GRADING' | 'ASSIGN_PRACTICE';

export type StudentAnalyticsSummary = {
  studentStatus: StudentStatus;
  statusReason: string;
  assignmentAveragePct: number | null;
  practiceAccuracyPct: number | null;
  overallMasteryPct: number | null;
  trend: TrendDirection;
  lastActiveAt: string | null;
  conceptsAtRisk: number;
  pendingSubmissions: number;
};

export type RecommendedAction = {
  priority: 1 | 2 | 3;
  label: string;
  reason: string;
  actionType: ActionType;
  href?: string;
};

export type ConceptRow = {
  conceptId: string;
  code: string;
  name: string;
  masteryScore: number;
  trend: string;
  evidenceCount: number;
};

export type ClassAnalyticsOverview = {
  kpis: {
    studentsNeedingAttention: number;
    classAssignmentAveragePct: number | null;
    syllabusProgressPct: number | null;
    pendingSubmissions: number;
  };
  priorityStudents: Array<{
    studentId: string;
    name: string;
    email: string | null;
    studentStatus: StudentStatus;
    statusReason: string;
  }>;
  classWeakConcepts: Array<{
    conceptId: string;
    code: string;
    name: string;
    averageMasteryPct: number;
    studentsBelowThreshold: number;
  }>;
  recentAssignments: Array<{
    assignmentId: string;
    title: string;
    submittedCount: number;
    totalStudents: number;
    classAveragePct: number | null;
    dueAt: string | null;
  }>;
};

export type StudentRosterRow = {
  id: string;
  name: string;
  email: string | null;
  gradeLevel: string | null;
  summary: StudentAnalyticsSummary;
};

export type AssignmentHistoryItem = {
  submissionId: string;
  assignmentId: string;
  title: string;
  dueAt: string | null;
  status: string;
  gradingStatus: string;
  submittedAt: string | null;
  gradedAt: string | null;
  marksScored: number | null;
  maxMarks: number | null;
  gradingSummary: GradingSummary | null;
  hasFullReport: boolean;
};

export type AssessmentHistoryItem = {
  sessionId: string;
  title: string;
  assessmentType: string;
  score: number;
  maxScore: number;
  accuracyPct: number;
  gradedAt: string;
};

export type PracticeAttemptItem = {
  attemptId: string;
  source: string;
  isCorrect: boolean;
  durationSec: number;
  errorCodes: string[];
  createdAt: string;
};

export type ErrorPatternItem = {
  errorCode: string;
  frequency: number;
  recentFrequency: number;
  severity: string;
  llmSummary: string | null;
  concept: { id: string; code: string; name: string };
};

export type StudentAnalyticsDetail = {
  student: { id: string; name: string; email: string | null; gradeLevel: string | null };
  summary: StudentAnalyticsSummary;
  narrative: string;
  dataFootnote: string;
  recommendedActions: RecommendedAction[];
  concepts: {
    needsWork: ConceptRow[];
    developing: ConceptRow[];
    strong: ConceptRow[];
  };
  errorPatterns: ErrorPatternItem[];
  assignments: AssignmentHistoryItem[];
  assessments: AssessmentHistoryItem[];
  practiceAttempts: PracticeAttemptItem[];
};

export type TimelinePoint = {
  weekStart: string;
  weekLabel: string;
  assignmentScorePct: number | null;
  practiceAccuracyPct: number | null;
};

export type StudentTimeline = {
  weeks: number;
  points: TimelinePoint[];
};

export type StatusInput = {
  missingOrOverdueCount: number;
  assignmentAveragePct: number | null;
  veryWeakConceptCount: number;
  trend: TrendDirection;
};
