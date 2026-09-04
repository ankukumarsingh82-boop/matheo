import { del, get, patch, post } from './api';
import { isPersistedQuestionId } from './worksheet/parse-marks-input';

export type DashboardSummary = {
  todayMinutes: number; todayGoalMinutes: number;
  streakDays: number; weeklyAccuracy: number; weeklyAccuracyDelta: number;
  /** 모의고사 응시 없으면 null — UI 가 "—" 로 표시. */
  expectedGrade: number | null; expectedGradeFrom: number | null;
};
export type Mastery = { subject: string; value: number; unitId: string };
export type RecommendCard = {
  tag: string; tagColor: string; unit: string; title: string;
  reason: string; time: string; type: string; icon: string;
  unitId: string | null;
};
export type WrongNoteCard = {
  id: string; problemId: string;
  noteMode: 'manual' | 'ai_solve' | 'practice';
  /** ConceptLesson chapter code — populated for NCERT-derived problems; null for legacy seed. */
  chapterCode?: string | null;
  problem: string;
  /** 실제 문제 본문 — 어떤 문제였는지 카드/모달에서 즉시 확인 */
  problemBody?: string;
  problemImageUrl?: string | null;
  /** 정답 — 상세 모달에서 노출 */
  problemAnswer?: string;
  /** 핵심 개념 — 상세 모달의 정답 ↔ AI 분석 사이에 표시 */
  problemConcept?: string | null;
  /** 관련 공식 — 개념 박스의 공식 라인 */
  problemFormula?: string | null;
  unit: string; subUnit: string;
  errorType: string; errorTypeRaw: string; insight: string;
  markingAnalysis?: {
    totalMarks?: number;
    awardedMarks?: number;
    finalAnswerCorrect?: boolean | null;
    hasConceptualError?: boolean | null;
    isComplete?: boolean | null;
    overallFeedback?: string;
    improvementFocus?: string;
    satisfiedSteps?: string[];
    missingSteps?: string[];
    stepResults?: Array<{
      order: number;
      criterion: string;
      expectedEvidence?: string | null;
      studentEvidence?: string | null;
      marks: number;
      awarded: number;
      isSatisfied: boolean;
      feedback: string;
    }>;
  } | null;
  diff: string; date: string; similarCount: number; status: string;
  // SM-2
  easinessFactor: number; repetitionCount: number; intervalDays: number;
  nextReviewAt: string | null; dueIn: string | null; isDue: boolean;
  lapseCount: number;
};
export type WrongNotesStats = {
  total: number; analyzed: number; mastered: number;
  masteredPct: number; retryAccuracy: number; dueCount: number;
};
export type ErrorDna = {
  distribution: Array<{ key: string; name: string; value: number; color: string }>;
  insight: string;
};
export type Pattern = { num: string; title: string; desc: string; count: number };
export type Diagnosis = {
  headline: string;
  weakUnit: string | null;
  /** 데이터 없으면 null — UI 가 '—' 표시. */
  weakScore: number | null;
  version: string | null;
  /** 데이터 없으면 null. */
  updatedAgo: string | null;
};
export type MentorMessage = { week: string; generatedAt: string; message: string; strength: string; nextGoal: string };
export type Heatmap = Array<{ day: number; intensity: number }>;
export type ActivityStats = { avgMinutesPerDay: number; totalProblems: number; avgAccuracy: number };
export type ReportCurrent = {
  totalHours: number; hoursDelta: number;
  problemsSolved: number; problemsPerDay: number;
  accuracyPct: number; accuracyDelta: number;
  aiScore: number;
  /** 모의고사 응시 없으면 null — UI 가 '—' 로 표시. */
  topPercentile: number | null;
};
export type TimeVsAccuracy = Array<{ week: string; time: number; accuracy: number }>;
export type FocusItem = { unit: string; area: string; priority: string; color: string; impact: string };
export type Achievement = { icon: string; title: string; sub: string; color: string };
export type GradeLevel = 'CLASS_6' | 'CLASS_7' | 'CLASS_8' | 'CLASS_9' | 'CLASS_10' | 'CLASS_11' | 'CLASS_12';
export type UserRole = 'STUDENT' | 'PARENT' | 'TEACHER' | 'PRINCIPAL' | 'ADMIN';
export type StudyGoal = 'BOARD' | 'JEE' | 'SCHOOL' | 'CATCHUP';
export type Me = {
  id: string; name: string; email: string | null;
  phone?: string | null;
  examDate: string; targetGrade: number; dDay: number;
  createdAt: string;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  gradeLevel?: GradeLevel | null;
  studyGoal?: StudyGoal | null;
  role?: UserRole;
  tenantId?: string | null;
  tenant?: { id: string; name: string; joinToken?: string } | null;
  impersonatedBy?: { id: string; name: string } | null;
  /** True when email is in ADMIN_EMAILS (admin console / HITL review). */
  adminConsoleAccess?: boolean;
};

// fetchers
export const fetchMe = () => get<Me>('/users/me');
export const fetchDashboardSummary = () => get<DashboardSummary>('/dashboard/summary');
export const fetchMastery = () => get<Mastery[]>('/mastery');
export const fetchToday = () => get<RecommendCard[]>('/recommendations/today');
export const fetchRecentMistakes = (limit = 3) => get<WrongNoteCard[]>('/wrong-notes/recent', { limit });
export const fetchWrongNotes = (params?: { unitName?: string; sort?: string; classId?: string }) => get<WrongNoteCard[]>('/wrong-notes', params);
export const fetchWrongNotesStats = (params?: { classId?: string }) => get<WrongNotesStats>('/wrong-notes/stats', params);
export const fetchErrorDna = () => get<ErrorDna>('/ai-coach/error-dna');
export const fetchPatterns = () => get<Pattern[]>('/ai-coach/patterns');
export const fetchDiagnosis = () => get<Diagnosis>('/ai-coach/diagnosis');
export const fetchMentorMessage = () => get<MentorMessage>('/ai-coach/mentor-message', { week: 'current' });
export const fetchHeatmap = (weeks = 12) => get<Heatmap>('/activity/heatmap', { weeks });
export const fetchStreak = () => get<{ days: number }>('/activity/streak');
export const fetchActivityStats = () => get<ActivityStats>('/activity/stats');
export const fetchReportCurrent = () => get<ReportCurrent>('/reports/weekly/current');
export const fetchTimeVsAccuracy = () => get<TimeVsAccuracy>('/reports/weekly/time-vs-accuracy');
export const fetchNextFocus = () => get<FocusItem[]>('/reports/weekly/next-focus');
export const fetchAchievements = () => get<Achievement[]>('/reports/weekly/achievements');

export type Calibration = {
  brier: number | null;
  attemptCount: number;
  buckets: Array<{
    bucket: string;
    meanConfidence: number | null;
    meanAccuracy: number | null;
    count: number;
  }>;
  insight: string;
  avgGap?: number;
};
export const fetchCalibration = () => get<Calibration>('/reports/calibration');

// ===== Weakness Dashboard / Adaptive Plan (Phase 2~3) =====
export type UnitBalance = {
  unitId: string;
  unitName: string;
  order: number;
  score: number;
  studyTimeMin: number;
  samples: number;
  efficiency: number | null;
};

export type StudyBalanceResult = {
  gini: number;
  balanced: boolean;
  totalStudyMin: number;
  perUnit: UnitBalance[];
  underStudied: UnitBalance[];
  lowEfficiency: UnitBalance[];
  warnings: string[];
};

export type AdaptivePlanTask = {
  task: string;
  unitName: string;
  durationMin: number;
  type: 'concept' | 'practice' | 'review' | 'mock-exam';
  reason: string;
};

export type AdaptivePlan = {
  summary: string;
  totalMinutes: number;
  tasks: AdaptivePlanTask[];
  balanceTip: string;
};

export type AdaptiveResponse =
  | (AdaptivePlan & { fallback?: false })
  | { fallback: true; cards: RecommendCard[] };

export const fetchBalance = () => get<StudyBalanceResult>('/recommendations/balance');
export const fetchAdaptive = (minutes?: number) =>
  get<AdaptiveResponse>('/recommendations/adaptive', minutes ? { minutes } : undefined);

// ===== AI 처방 시스템 (Phase 2~3) =====
export type ConceptMastery = {
  id: string;
  userId: string;
  conceptId: string;
  masteryScore: number;
  trend: 'UP' | 'DOWN' | 'STABLE';
  evidenceCount: number;
  recentAccuracy: number;
  averageResponseTimeSec: number;
  hintUsageRate: number;
  confidenceGap: number;
  lastAttemptAt: string | null;
  updatedBy: 'RULE_BASED' | 'LLM' | 'HYBRID' | 'TEACHER_OVERRIDE';
  concept: { id: string; code: string; name: string; gradeLevel: string | null };
};

export type MasteryEventRow = {
  id: string;
  masteryScore: number;
  delta: number;
  evidenceCount: number;
  createdAt: string;
};

export type ErrorPatternRow = {
  id: string;
  conceptId: string;
  errorCode: 'SIGN' | 'ALG' | 'CON' | 'FORMULA' | 'GRAPH' | 'UNIT' | 'CALC' | 'LOGIC';
  frequency: number;
  recentFrequency: number;
  severity: 'low' | 'medium' | 'high';
  status: 'ACTIVE' | 'IMPROVING' | 'RESOLVED';
  llmSummary: string | null;
  lastDetectedAt: string;
  concept: { id: string; code: string; name: string };
};

export type ReviewScheduleRow = {
  conceptId: string;
  conceptName: string;
  masteryScore: number;
  daysSinceLast: number | null;
  forgettingRisk: number;
  priority: 'high' | 'medium' | 'low';
};

export type NextProblemRec = {
  problemId: string;
  reason: string;
  targetConceptId: string;
  targetErrorCode: string | null;
  expectedDifficulty: number;
  recommendationLogId: string;
};

export type SimilarProblemRec = {
  problemId: string;
  reason: string;
  recommendationLogId: string;
};

/** 명세서 §7 — 5개 미만일 때 shortfallReason 명시. */
export type SimilarProblemResponse = {
  items: SimilarProblemRec[];
  requested: number;
  returned: number;
  shortfallReason?: string;
};

export type WeeklyReportFull = {
  id: string;
  isoWeek: string;
  weekStart: string;
  weekEnd: string | null;
  totalHours: number; problemsSolved: number; accuracyPct: number; aiScore: number;
  totalSessions: number; totalAttempts: number; averageStudyDurationSec: number;
  studentSummary: string | null;
  parentSummary: string | null;
  teacherSummary: string | null;
  topImprovedConcepts: string[];
  weakConcepts: string[];
  repeatedErrorPatterns: string[];
  recommendedNextGoals: string[];
  generatedAt: string;
};
export type WeeklyReportListItem = Pick<WeeklyReportFull,
  'id' | 'isoWeek' | 'weekStart' | 'weekEnd' | 'totalHours' | 'problemsSolved' |
  'accuracyPct' | 'aiScore' | 'totalSessions' | 'totalAttempts' | 'generatedAt'>;

export const fetchConceptMastery   = () => get<ConceptMastery[]>('/mastery/trajectory');
export const fetchConceptHistory   = (conceptId: string, take = 30) =>
  get<MasteryEventRow[]>(`/mastery/trajectory/${conceptId}/history`, { take });
export const fetchActivePatterns   = () => get<ErrorPatternRow[]>('/mastery/error-patterns/active');
export const fetchReviewSchedule   = () => get<ReviewScheduleRow[]>('/recommendations/review-schedule');
export const fetchNextProblem      = (sessionId?: string) =>
  get<NextProblemRec | null>('/recommendations/next-problem', sessionId ? { sessionId } : undefined);
export const fetchSimilarForAttempt = (attemptId: string) =>
  get<SimilarProblemResponse>(`/recommendations/similar/${attemptId}`);
export const fetchWeeklyList       = () => get<WeeklyReportListItem[]>('/reports/weekly');
export const fetchWeeklyById       = (id: string) => get<WeeklyReportFull>(`/reports/weekly/by-id/${id}`);

// ===== Students (Teacher / Parent 권한) =====
export type StudentRow = {
  id: string; name: string; email: string | null;
  gradeLevel: string | null; schoolLevel: string | null;
  createdAt: string;
};
export const fetchTeacherStudents = () => get<StudentRow[]>('/students/teacher/list');
export const fetchStudentMastery  = (studentId: string) => get<ConceptMastery[]>(`/students/${studentId}/mastery`);
export const fetchStudentPatterns = (studentId: string) => get<ErrorPatternRow[]>(`/students/${studentId}/error-patterns/active`);
export const fetchStudentWeekly   = (studentId: string) => get<WeeklyReportListItem[]>(`/students/${studentId}/weekly-reports`);

export type TeacherClassRow = {
  id: string;
  name: string;
  subject: string;
  gradeLevel: string | null;
  section: string | null;
  currentChapter?: string | null;
  currentTopic?: string | null;
  syllabusProgress?: number | null;
  studentCount: number;
  assignmentCount: number;
  pendingSubmissionsCount?: number;
  joinCode?: string | null;
  joinCodeEnabled?: boolean;
  updatedAt: string;
};

export type ClassKnowledgeItem = {
  id: string;
  kind: string;
  scope: string;
  title: string;
  description: string | null;
  chapter: string | null;
  topic: string | null;
  fileUrl: string | null;
  textContent: string | null;
  createdAt: string;
};

export type ClassAssignment = {
  id: string;
  title: string;
  instructions: string;
  kind: string;
  status: string;
  fileUrl: string | null;
  fileName: string | null;
  totalMarks: number | null;
  dueAt: string | null;
  publishedAt: string | null;
};

export type WorksheetQuestion = {
  id?: string;
  position: number;
  kind: string;
  questionRef: string | null;
  prompt: string;
  answer: string | null;
  marks: number | null;
  sourceLabel: string | null;
  options?: Record<string, unknown> | null;
  solution?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
};

export type WorksheetDraft = {
  id: string;
  title: string;
  sourceKind: string;
  subject: string;
  gradeLevel: string | null;
  bookLabel: string | null;
  chapterLabel: string | null;
  exerciseLabel: string | null;
  instructions: string | null;
  uploadedFileUrl: string | null;
  uploadedFileName: string | null;
  status: string;
  publishedAt: string | null;
  metadata?: Record<string, unknown> | null;
  questions: WorksheetQuestion[];
  publishedAssignments: Array<{
    id: string;
    title: string;
    status: string;
    dueAt: string | null;
    publishedAt: string | null;
  }>;
};

export type LessonPlanBlock = {
  id?: string;
  position: number;
  kind: string;
  title: string;
  body: string;
  durationMin: number | null;
  metadata?: Record<string, unknown> | null;
};

export type LessonPlanDraft = {
  id: string;
  title: string;
  topic: string;
  gradeLevel: string | null;
  durationMin: number;
  status: string;
  teachingGoal: string | null;
  homeworkNote: string | null;
  metadata?: Record<string, unknown> | null;
  blocks: LessonPlanBlock[];
};

export type AssignmentSubmissionRow = {
  id: string;
  status: string;
  gradingStatus?: string;
  answerText: string | null;
  marksScored: number | null;
  maxMarks: number | null;
  teacherNote: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
  releasedToStudentAt?: string | null;
  updatedAt?: string;
  student: {
    id: string;
    name: string;
    email: string;
    gradeLevel: string | null;
  };
  answerCopies: Array<{
    id: string;
    kind: string;
    fileUrl: string | null;
    fileName: string | null;
    mimeType?: string | null;
    sizeBytes?: number | null;
    textContent: string | null;
    ocrText: string | null;
  }>;
};

export type ClassAnnouncement = {
  id: string;
  classId: string;
  title: string;
  body: string;
  pinned: boolean;
  publishedAt: string;
  expiresAt: string | null;
};

export type StudentStatus = 'AT_RISK' | 'NEEDS_SUPPORT' | 'ON_TRACK' | 'EXCELLING';
export type TrendDirection = 'IMPROVING' | 'STABLE' | 'DECLINING';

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

export type ErrorPatternItem = {
  errorCode: string;
  frequency: number;
  recentFrequency: number;
  severity: string;
  llmSummary: string | null;
  concept: { id: string; code: string; name: string };
};

export type ConceptRow = {
  conceptId: string;
  code: string;
  name: string;
  masteryScore: number;
  trend: string;
  evidenceCount: number;
};

export type RecommendedAction = {
  priority: 1 | 2 | 3;
  label: string;
  reason: string;
  actionType: 'RETEACH' | 'FOLLOW_UP' | 'REVIEW_GRADING' | 'ASSIGN_PRACTICE';
  href?: string;
};

export type TeacherStudentAnalytics = {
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
  assignments: Array<{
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
    gradingSummary: import('../types/grading').GradingSummary | null;
    hasFullReport: boolean;
  }>;
  assessments: Array<{
    sessionId: string;
    title: string;
    assessmentType: string;
    score: number;
    maxScore: number;
    accuracyPct: number;
    gradedAt: string;
  }>;
  practiceAttempts: Array<{
    attemptId: string;
    source: string;
    isCorrect: boolean;
    durationSec: number;
    errorCodes: string[];
    createdAt: string;
  }>;
};

export type StudentTimeline = {
  weeks: number;
  points: Array<{
    weekStart: string;
    weekLabel: string;
    assignmentScorePct: number | null;
    practiceAccuracyPct: number | null;
  }>;
};

export type JoinCodePreview = {
  id: string;
  name: string;
  subject: string;
  gradeLevel: string | null;
  section: string | null;
  currentChapter?: string | null;
  currentTopic?: string | null;
  syllabusProgress?: number | null;
  teacher: { id: string; name: string } | null;
};

export type StudentClassSummary = {
  id: string;
  name: string;
  subject: string;
  gradeLevel: string | null;
  section: string | null;
  currentChapter?: string | null;
  currentTopic?: string | null;
  syllabusProgress?: number | null;
  teacher: { id: string; name: string } | null;
  announcementCount: number;
  assignmentCount: number;
  pendingAssignmentCount: number;
};

type StudentClassPortalAssignment = {
  id: string;
  title: string;
  instructions: string;
  kind: string;
  status: string;
  totalMarks: number | null;
  dueAt: string | null;
  publishedAt: string | null;
  fileUrl: string | null;
  fileName: string | null;
  topic?: string | null;
  chapterLabel?: string | null;
  exerciseLabel?: string | null;
  bookLabel?: string | null;
  questions: Array<{
    position: number;
    kind: string;
    prompt: string;
    marks: number | null;
    sourceLabel: string | null;
    questionType: string | null;
    sectionLabel: string | null;
    options: Array<{ key: string; text: string }>;
    subParts?: Array<{ body: string; questionNumber?: string; marks?: number }>;
    orBranches?: Array<{ label: string; text: string; subParts?: string[] }>;
    diagramSvg?: string | null;
    diagramText?: string | null;
    diagrams?: Array<{
      label?: string | null;
      diagramText?: string;
      diagramSvg?: string | null;
      diagramVerifyStatus?: 'matched' | 'failed' | 'skipped';
    }>;
  }>;
  submission: {
    id: string;
    status: string;
    gradingStatus?: string;
    gradingProgress?: {
      node: string;
      label: string;
      markedCount?: number;
      totalCount?: number;
      startedAt: string;
    } | null;
    gradingError?: string | null;
    answerText: string | null;
    submittedAt: string | null;
    marksScored: number | null;
    maxMarks: number | null;
    teacherNote: string | null;
    releasedToStudentAt?: string | null;
    answerCopies: Array<{
      id: string;
      kind: string;
      fileUrl: string | null;
      fileName: string | null;
      mimeType?: string | null;
      sizeBytes?: number | null;
      ocrText: string | null;
      textContent: string | null;
    }>;
  } | null;
};

export type StudentPortalSubmission = NonNullable<StudentClassPortalAssignment['submission']>;

export type StudentClassPortal = {
  classRoom: {
    id: string;
    name: string;
    subject: string;
    gradeLevel: string | null;
    section: string | null;
    currentChapter?: string | null;
    currentTopic?: string | null;
    syllabusProgress?: number | null;
    teacher: { id: string; name: string } | null;
  };
  announcements: ClassAnnouncement[];
  assignments: StudentClassPortalAssignment[];
};

export type SubmitStudentAssignmentResult = {
  submission: StudentPortalSubmission;
  gradingQueued?: boolean;
  savedWrongNote?: boolean;
  wrongNoteMessage?: string | null;
};

export const fetchTeacherClasses = () => get<TeacherClassRow[]>('/teacher/classes');
export const createTeacherClass = (body: {
  name: string;
  subject?: string;
  gradeLevel?: string;
  section?: string;
  description?: string;
  currentChapter?: string;
  currentTopic?: string;
  syllabusProgress?: number;
}) =>
  post<TeacherClassRow>('/teacher/classes', body);
export const fetchTeacherClass = (classId: string) => get<TeacherClassRow>(`/teacher/classes/${classId}`);
export const fetchClassStudents = (classId: string) => get<StudentRow[]>(`/teacher/classes/${classId}/students`);
export const addStudentToClass = (classId: string, studentId: string) =>
  post<StudentRow>(`/teacher/classes/${classId}/students`, studentId.includes('@') ? { email: studentId } : { studentId });
export const removeStudentFromClass = (classId: string, studentId: string) =>
  del<{ ok: boolean }>(`/teacher/classes/${classId}/students/${studentId}`);
export const archiveStudentInClass = (classId: string, studentId: string) =>
  patch(`/teacher/classes/${classId}/students/${studentId}/archive`);
export const fetchClassKnowledge = (classId: string) => get<ClassKnowledgeItem[]>(`/teacher/classes/${classId}/knowledge`);
export const fetchGlobalClassKnowledge = (classId: string) => get<ClassKnowledgeItem[]>(`/teacher/classes/${classId}/knowledge/global`);
export const createClassTextKnowledge = (classId: string, body: { title: string; textContent: string; description?: string; chapter?: string; topic?: string }) =>
  post<ClassKnowledgeItem>(`/teacher/classes/${classId}/knowledge/text`, body);
export const fetchClassAssignments = (classId: string) => get<ClassAssignment[]>(`/teacher/classes/${classId}/assignments`);
export const createClassAssignment = (classId: string, body: { title: string; instructions: string; totalMarks?: number; dueAt?: string | null }) =>
  post<ClassAssignment>(`/teacher/classes/${classId}/assignments`, body);
export const publishClassAssignment = (classId: string, assignmentId: string) =>
  post<ClassAssignment>(`/teacher/classes/${classId}/assignments/${assignmentId}/publish`, {});
export const closeClassAssignment = (classId: string, assignmentId: string) =>
  post<ClassAssignment>(`/teacher/classes/${classId}/assignments/${assignmentId}/close`, {});
export const fetchClassWorksheets = (classId: string) => get<WorksheetDraft[]>(`/teacher/classes/${classId}/worksheets`);
export const createClassWorksheet = (classId: string, body: {
  title: string;
  sourceKind: string;
  gradeLevel?: string;
  subject?: string;
  bookLabel?: string;
  chapterLabel?: string;
  exerciseLabel?: string;
  instructions?: string;
  questions?: WorksheetQuestion[];
}) => post<WorksheetDraft>(`/teacher/classes/${classId}/worksheets`, {
  ...body,
  questions: body.questions ? sanitizeWorksheetQuestionsForApi(body.questions) : undefined,
});
function sanitizeWorksheetQuestionsForApi(questions: WorksheetQuestion[]) {
  return questions.map(({ id, ...question }) =>
    isPersistedQuestionId(id) ? { id, ...question } : question,
  );
}

export const updateClassWorksheet = (classId: string, worksheetId: string, body: {
  title?: string;
  sourceKind?: string;
  bookLabel?: string | null;
  chapterLabel?: string | null;
  exerciseLabel?: string | null;
  uploadedFileName?: string | null;
  instructions?: string | null;
  status?: string;
  metadata?: Record<string, unknown> | null;
  questions?: WorksheetQuestion[];
}) => patch<WorksheetDraft>(`/teacher/classes/${classId}/worksheets/${worksheetId}`, {
  ...body,
  questions: body.questions ? sanitizeWorksheetQuestionsForApi(body.questions) : undefined,
});

export const updateClassWorksheetQuestionMarks = (
  classId: string,
  worksheetId: string,
  questionId: string,
  marks: number,
) =>
  patch<WorksheetQuestion>(
    `/teacher/classes/${classId}/worksheets/${worksheetId}/questions/${encodeURIComponent(questionId)}`,
    { marks },
  );
export const generateClassWorksheet = (classId: string, body: {
  title?: string;
  sourceKind?: string;
  gradeLevel?: string;
  subject?: string;
  bookLabel?: string;
  chapterLabel?: string;
  exerciseLabel?: string;
  questionRefs?: string;
  pastedText?: string;
  instructions?: string;
}) => post<WorksheetDraft>(`/teacher/classes/${classId}/worksheets/generate`, body);
export const uploadClassWorksheet = (classId: string, body: FormData) =>
  post<WorksheetDraft>(`/teacher/classes/${classId}/worksheets/upload`, body, { isMultipart: true });

export { uploadAndExtractWorksheet } from './corrector/extract-stream';
export type { WorksheetExtractStreamEvent } from './corrector/extract-stream';

export type KbLibraryBook = {
  documentId: string;
  title: string;
  classLevel: string;
  subject: string;
  chapterCount: number;
};

export type KbChapter = {
  id: string;
  documentId?: string;
  canonicalChapterId?: string;
  chapterNumber: number;
  title: string;
  questionCount: number;
  bookLabel?: string;
  partLabel?: string;
};

export const fetchKbLibrary = (classId: string, params?: { classLevel?: string; subject?: string }) =>
  get<KbLibraryBook[]>(`/teacher/classes/${classId}/kb/library`, params);

export const fetchKbChapters = (
  classId: string,
  params: { classLevel: string; subject: string } | { documentId: string },
) => get<KbChapter[]>(`/teacher/classes/${classId}/kb/chapters`, params);

export type KbConceptOption = {
  code: string;
  name: string;
  codes?: string[];
};

export const fetchKbConcepts = (
  classId: string,
  params: {
    classLevel: string;
    subject: string;
    canonicalChapterId?: string;
    documentId?: string;
    chapterNumber?: number;
  },
) => get<{ items: KbConceptOption[] }>(`/teacher/classes/${classId}/kb/concepts`, params);

export type CustomSelectQuestionType = 'mcq' | 'very_short' | 'short' | 'long' | 'case_study';

export type KbBrowseQuestion = {
  id: string;
  documentId: string;
  chapterNumber: number;
  questionType: CustomSelectQuestionType;
  body: string;
  answer: string | null;
  options: unknown;
  subQuestions: unknown;
  casePassage: string | null;
  difficulty: string | null;
  bloomLevel: string | null;
  diagrams: Array<{
    label: string | null;
    diagramImageUrl: string;
    diagramText?: string;
  }>;
  diagramImageUrls: string[];
  usedInClass: boolean;
  lastUsedAt: string | null;
};

export type KbBrowseQuestionsResponse = {
  items: KbBrowseQuestion[];
  total: number;
  offset: number;
  limit: number;
  sectionCounts: Record<CustomSelectQuestionType, number>;
};

export const fetchKbQuestions = (
  classId: string,
  params: {
    classLevel: string;
    subject: string;
    questionType: CustomSelectQuestionType;
    canonicalChapterId?: string;
    documentId?: string;
    chapterNumber?: number;
    concept?: string;
    offset?: number;
    limit?: number;
  },
) => get<KbBrowseQuestionsResponse>(`/teacher/classes/${classId}/kb/questions`, params);

export const customSelectWorksheet = (
  classId: string,
  body: {
    questionIds: string[];
    marksByType?: Partial<Record<CustomSelectQuestionType, number>>;
    classLevel?: string;
    subject?: string;
    title?: string;
    chapterSelections?: Array<{
      canonicalChapterId?: string;
      documentId?: string;
      chapterNumber?: number;
      title?: string;
    }>;
  },
) => post<WorksheetDraft>(`/teacher/classes/${classId}/worksheets/custom-select`, body);

export type NewIngestTypeCountsResponse = {
  available: boolean;
  mcq: number;
  short: number;
  long: number;
  caseStudy: number;
  total: number;
};

export const fetchNewIngestTypeCounts = (
  classId: string,
  params: {
    classLevel: string;
    subject: string;
    canonicalChapterIds?: string;
    documentId?: string;
    chapterNumber?: number;
  },
) => get<NewIngestTypeCountsResponse>(`/teacher/classes/${classId}/kb/new-ingest-type-counts`, params);

export const quickGenerateWorksheet = (classId: string, body: {
  documentId?: string;
  classLevel: string;
  subject: string;
  classSection?: string;
  chapterSelections: Array<{
    canonicalChapterId?: string;
    documentId?: string;
    chapterNumber: number;
    title?: string;
  }>;
  chapterNumbers?: number[];
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed';
  sections: Array<{
    id: string;
    label: string;
    questionType: 'mcq' | 'very_short' | 'short' | 'long' | 'case_study';
    questionCount: number;
    marksPerQuestion: number;
  }>;
  title?: string;
  bookTitle?: string;
  dumpAllNewIngest?: boolean;
}) => post<WorksheetDraft>(`/teacher/classes/${classId}/worksheets/quick-generate`, body);

export type WorksheetAiEditResponse = {
  suggested: {
    id: string;
    body: string;
    questionType: string;
    options?: Array<{ key: string; text: string }>;
    correctOption?: string;
    answer?: string;
    solutionSteps?: string[];
    marks?: number;
  };
  rationale?: string;
};

export const aiEditWorksheetQuestion = (
  classId: string,
  worksheetId: string,
  questionId: string,
  body: { instruction?: string },
) =>
  post<WorksheetAiEditResponse>(
    `/teacher/classes/${classId}/worksheets/${worksheetId}/questions/${encodeURIComponent(questionId)}/ai-edit`,
    body,
  );

export type QuestionDiagramUploadResult = {
  question: WorksheetQuestion;
  diagramImageUrl: string;
  diagramImageUrls: string[];
};

export const uploadWorksheetQuestionDiagram = (
  classId: string,
  worksheetId: string,
  questionId: string,
  file: File,
  opts?: { partIndex?: number; label?: string },
) => {
  const body = new FormData();
  body.append('file', file);
  if (opts?.partIndex !== undefined) body.append('partIndex', String(opts.partIndex));
  if (opts?.label) body.append('label', opts.label);
  return post<QuestionDiagramUploadResult>(
    `/teacher/classes/${classId}/worksheets/${worksheetId}/questions/${encodeURIComponent(questionId)}/diagram`,
    body,
    { isMultipart: true },
  );
};

export const attachWorksheetQuestionDiagramAsset = (
  classId: string,
  worksheetId: string,
  questionId: string,
  body: { assetId: string; partIndex?: number; label?: string },
) =>
  post<QuestionDiagramUploadResult>(
    `/teacher/classes/${classId}/worksheets/${worksheetId}/questions/${encodeURIComponent(questionId)}/diagram/attach-asset`,
    body,
  );

export const removeWorksheetQuestionDiagram = (
  classId: string,
  worksheetId: string,
  questionId: string,
  opts?: { partIndex?: number },
) => {
  const params =
    opts?.partIndex !== undefined ? `?partIndex=${encodeURIComponent(String(opts.partIndex))}` : '';
  return del<{ question: WorksheetQuestion; diagramImageUrls: string[] }>(
    `/teacher/classes/${classId}/worksheets/${worksheetId}/questions/${encodeURIComponent(questionId)}/diagram${params}`,
  );
};

export const downloadWorksheetPdf = async (classId: string, worksheetId: string, answerKey = false) => {
  const { api } = await import('./api');
  const response = await api.get(`/teacher/classes/${classId}/worksheets/${worksheetId}/pdf`, {
    params: answerKey ? { answerKey: 'true' } : undefined,
    responseType: 'blob',
  });
  const blob = new Blob([response.data], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `worksheet-${worksheetId}${answerKey ? '-answers' : ''}.pdf`;
  anchor.click();
  URL.revokeObjectURL(url);
};

export const createAssignmentFromWorksheet = (classId: string, worksheetId: string) =>
  post<ClassAssignment>(`/teacher/classes/${classId}/assignments/from-worksheet/${worksheetId}`, {});

export type WorksheetPublishPrep = {
  worksheetId: string;
  title: string;
  isQuickGenerate: boolean;
  needsAnswerKey: boolean;
  totalMarks: number;
  questions: Array<{
    id: string;
    position: number;
    questionRef: string | null;
    kind: string;
    prompt: string;
    marks: number | null;
    suggestedMarks: number;
    hasAnswer: boolean;
  }>;
};

export const fetchWorksheetPublishPrep = (classId: string, worksheetId: string) =>
  get<WorksheetPublishPrep>(`/teacher/classes/${classId}/worksheets/${worksheetId}/publish-prep`);

export const publishWorksheetWithMarks = (
  classId: string,
  worksheetId: string,
  body: {
    marks: Array<{ worksheetQuestionId: string; maxMarks: number }>;
    autoReleaseGrades?: boolean;
    dueAt?: string;
    note?: string;
  },
) => post<ClassAssignment>(`/teacher/classes/${classId}/worksheets/${worksheetId}/publish`, body);

export type AssignmentGradingHubResponse = {
  assignment: {
    id: string;
    title: string;
    totalMarks: number | null;
    autoReleaseGrades: boolean;
    gradingEnabled: boolean;
  };
  submissions: Array<{
    id: string;
    student: { id: string; name: string; email: string };
    status: string;
    gradingStatus: string;
    marksScored: number | null;
    maxMarks: number | null;
    submittedAt: string | null;
    gradedAt: string | null;
    releasedToStudentAt: string | null;
    needsReview: boolean;
    briefReport: string | null;
    answerCopyCount?: number;
    hasFullReport?: boolean;
    answerCopies?: Array<{
      id: string;
      kind: string;
      fileUrl: string | null;
      fileName: string | null;
      mimeType?: string | null;
      ocrText: string | null;
      textContent: string | null;
    }>;
    questionGrades: Array<{
      id: string;
      questionNumber: string;
      prompt: string;
      maxMarks: number;
      awardedMarks: number | null;
      needsReview: boolean;
    }>;
  }>;
};

export const fetchAssignmentGradingHub = (classId: string, assignmentId: string) =>
  get<AssignmentGradingHubResponse>(`/teacher/classes/${classId}/assignments/${assignmentId}/grading`);

export type TeacherSubmissionGradingResult = StudentGradingResult & {
  student: { id: string; name: string; email: string };
  submittedAt: string | null;
  gradedAt: string | null;
  releasedToStudentAt: string | null;
  autoReleaseGrades: boolean;
  gradingSummary: import('../types/grading').GradingSummary | null;
  briefReport: string | null;
  gradingError: string | null;
  answerCopies: Array<{
    id: string;
    kind: string;
    fileUrl: string | null;
    fileName: string | null;
    mimeType?: string | null;
    ocrText: string | null;
    textContent: string | null;
  }>;
};

export const fetchTeacherSubmissionGradingResult = (
  classId: string,
  assignmentId: string,
  submissionId: string,
) =>
  get<TeacherSubmissionGradingResult>(
    `/teacher/classes/${classId}/assignments/${assignmentId}/submissions/${submissionId}/grading-result`,
  );

export const releaseSubmissionGrades = (classId: string, assignmentId: string, submissionId: string) =>
  post(`/teacher/classes/${classId}/assignments/${assignmentId}/submissions/${submissionId}/release`, {});

export const releaseSubmissionGradesBulk = (
  classId: string,
  assignmentId: string,
  submissionIds: string[],
) =>
  post(`/teacher/classes/${classId}/assignments/${assignmentId}/submissions/release-bulk`, {
    submissionIds,
  });

export type StudentGradingResult = {
  assignmentTitle: string;
  releasedAt: string | null;
  gradingStatus: string;
  gradingError?: string | null;
  marksScored: number | null;
  maxMarks: number | null;
  teacherNote: string | null;
  hinglishAvailable?: boolean;
  feedbackStyle?: 'en' | 'hinglish';
  feedbackStyleWarning?: string | null;
  feedbackStyleError?: 'sarvam_timeout' | 'sarvam_error' | 'parse_failed' | 'math_restore_failed' | null;
  report: {
    scoreEarned: number;
    scorePossible: number;
    scorePercent: number;
    letterBand: string;
    verdict: string;
    improvementFocus: string;
    solutionsIncomplete?: boolean;
    items: Array<{
      questionNumber: string;
      awardedMarks: number | null;
      maxMarks: number;
      feedback: string;
      prompt?: string;
      /** Image sources — render with AuthBlobImage; never show as text. */
      diagramImageUrls?: string[];
      extractedAnswer?: string | null;
      studentWork?: string | null;
      kind?: string | null;
      questionType?: string | null;
      markingRationale?: string;
      strengths?: string[];
      conceptualWeaknesses?: Array<{
        area: string;
        description: string;
        severity: 'minor' | 'moderate' | 'major';
        evidence?: string;
        remediation?: string;
      }>;
      confidence?: number | null;
      improvementFocus?: string;
      modelSolution?: {
        steps: Array<{ id: string; text: string }>;
        solution?: string | null;
        finalAnswer?: string | null;
        keyIdea?: string | null;
      } | null;
      stepResults?: Array<{
        stepId: string;
        order: number;
        criterion: string;
        maxMarks: number;
        awardedMarks: number;
        status: 'AWARDED' | 'PARTIAL' | 'DEDUCTED' | 'NOT_ATTEMPTED';
        evidenceQuote?: string;
        reason?: string;
        isSatisfied?: boolean;
      }>;
      satisfiedSteps?: string[];
      missingSteps?: string[];
    }>;
  } | null;
};

export const fetchStudentGradingResult = (
  classId: string,
  assignmentId: string,
  style: 'en' | 'hinglish' = 'en',
) =>
  get<StudentGradingResult>(
    `/student/classes/${classId}/assignments/${assignmentId}/my-grading-result`,
    { style },
    { timeout: style === 'hinglish' ? 90_000 : undefined },
  );

export type StudentLearningReflection = {
  assignmentTitle: string;
  topic: string;
  scoreEarned: number;
  scorePossible: number;
  scorePercent: number;
  understandingLevel: 'strong' | 'developing' | 'building';
  understandingLabel: string;
  understandingSubtext: string;
  strength: string;
  nextOpportunity: string;
  growth: {
    kind: 'first' | 'improving' | 'declining' | 'stable';
    previousScore: number | null;
    previousMaxMarks: number | null;
    previousAssignmentTitle: string | null;
    message: string;
  };
  rememberQuote: string;
  footerQuote: string;
  releasedToStudentAt: string | null;
};

export const fetchStudentLearningReflection = (classId: string, assignmentId: string) =>
  get<StudentLearningReflection>(`/student/classes/${classId}/assignments/${assignmentId}/my-learning-reflection`);

export const fetchClassLessonPlans = (classId: string) => get<LessonPlanDraft[]>(`/teacher/classes/${classId}/lesson-plans`);
export const createClassLessonPlan = (classId: string, body: {
  title: string;
  topic: string;
  gradeLevel?: string | null;
  durationMin?: number;
  teachingGoal?: string;
  homeworkNote?: string;
  blocks?: LessonPlanBlock[];
}) => post<LessonPlanDraft>(`/teacher/classes/${classId}/lesson-plans`, body);
export const updateClassLessonPlan = (classId: string, lessonPlanId: string, body: {
  title?: string;
  topic?: string;
  gradeLevel?: string | null;
  durationMin?: number | null;
  status?: string;
  teachingGoal?: string | null;
  homeworkNote?: string | null;
  blocks?: LessonPlanBlock[];
}) => patch<LessonPlanDraft>(`/teacher/classes/${classId}/lesson-plans/${lessonPlanId}`, body);
export const generateClassLessonPlan = (classId: string, body: {
  title?: string;
  topic: string;
  gradeLevel?: string | null;
  durationMin?: number;
  teachingGoal?: string;
  homeworkNote?: string;
  teacherNotes?: string;
}) => post<LessonPlanDraft>(`/teacher/classes/${classId}/lesson-plans/generate`, body);
export const fetchAssignmentSubmissions = (classId: string, assignmentId: string) =>
  get<AssignmentSubmissionRow[]>(`/teacher/classes/${classId}/assignments/${assignmentId}/submissions`);
export const gradeClassSubmission = (classId: string, assignmentId: string, submissionId: string, body: {
  marksScored?: number | null;
  maxMarks?: number | null;
  teacherNote?: string | null;
}) =>
  patch<AssignmentSubmissionRow>(`/teacher/classes/${classId}/assignments/${assignmentId}/submissions/${submissionId}/grade`, body);
export const fetchClassAnalyticsOverview = (classId: string) =>
  get<ClassAnalyticsOverview>(`/teacher/classes/${classId}/analytics/overview`);
export const fetchClassAnalyticsStudents = (classId: string) =>
  get<StudentRosterRow[]>(`/teacher/classes/${classId}/analytics/students`);
export const fetchTeacherStudentAnalytics = (classId: string, studentId: string) =>
  get<TeacherStudentAnalytics>(`/teacher/classes/${classId}/students/${studentId}/analytics`);
export const fetchTeacherStudentTimeline = (classId: string, studentId: string, weeks = 8) =>
  get<StudentTimeline>(`/teacher/classes/${classId}/students/${studentId}/analytics/timeline?weeks=${weeks}`);
export const fetchClassAnnouncements = (classId: string) =>
  get<ClassAnnouncement[]>(`/teacher/classes/${classId}/announcements`);
export const createClassAnnouncement = (classId: string, body: {
  title: string;
  body: string;
  pinned?: boolean;
  expiresAt?: string | null;
}) => post<ClassAnnouncement>(`/teacher/classes/${classId}/announcements`, body);
export const updateClassAnnouncement = (classId: string, announcementId: string, body: Partial<ClassAnnouncement>) =>
  patch<ClassAnnouncement>(`/teacher/classes/${classId}/announcements/${announcementId}`, body);
export const deleteClassAnnouncement = (classId: string, announcementId: string) =>
  del<{ ok: boolean }>(`/teacher/classes/${classId}/announcements/${announcementId}`);
export const regenerateClassJoinCode = (classId: string) =>
  post<{ joinCode: string }>(`/teacher/classes/${classId}/join-code/regenerate`, {});
export const updateClassJoinCode = (classId: string, body: { enabled: boolean; expiresAt?: string | null }) =>
  patch<{ joinCode: string; joinCodeEnabled: boolean; joinCodeExpiresAt: string | null }>(`/teacher/classes/${classId}/join-code`, body);
export const previewClassJoinCode = (joinCode: string) => get<JoinCodePreview>(`/classes/join-code/${joinCode}`);
export const joinClassByCode = (joinCode: string) => post(`/classes/join-code/${joinCode}/join`, {});
export const fetchStudentClasses = () => get<StudentClassSummary[]>('/student/classes');
export const fetchStudentClassPortal = (classId: string) => get<StudentClassPortal>(`/student/classes/${classId}`);
export const submitStudentAssignment = (classId: string, assignmentId: string, body: FormData) =>
  post<SubmitStudentAssignmentResult>(
    `/student/classes/${classId}/assignments/${assignmentId}/submit`,
    body,
    { isMultipart: true, timeout: 120_000 },
  );

// ===== 단건 조회 =====
export type WrongNoteDetail = WrongNoteCard & { similar: Array<{ id: string; source: string; difficulty: string }> };
export type ProblemChoice = {
  id: string; choiceIndex: number; text: string;
  // isCorrect/distractorType/rationale은 클라이언트에 노출되지 않음
};
export type ProblemStep = {
  id: string; stepIndex: number;
  stepType: 'CONCEPT' | 'PROCESS' | 'ANSWER';
  prompt: string;
  choices: ProblemChoice[];
};
export type Problem = {
  id: string; source: string; unitId: string; subUnitId: string | null;
  difficulty: string; body: string; formula: string | null;
  /** 핵심 개념 — 정답/오답 피드백에 사용 */
  concept: string | null;
  // answer 필드는 응시 중 클라이언트로 노출되지 않음
  imageUrl: string | null; hint: string | null;
  steps?: ProblemStep[];
};
export type Hint = { hint: string | null };
export type StudySession = {
  id: string; unitId: string; sessionNumber: number; totalSessions: number;
  currentStep: number; startedAt: string; endedAt: string | null;
};
/** 명세서 §3-1 정합: 실 문제 + 학생 mastery/error-pattern 기반 5단계 JSON 가이드. */
export type GuideStep = { num: number; title: string; desc: string; current: boolean; done: boolean };
export type SessionGuide = {
  perspective: '공식 중심' | '단계별' | '시각화' | '실생활 예시';
  problemId: string | null;
  steps: GuideStep[];
  validationStatus: 'validated' | 'fallback' | 'empty';
  parseError?: string | null;
  text: string;                  // 호환 — 옛 UI 가 단순 text 만 쓸 때
  inputTokens: number;
  outputTokens: number;
};
export type Unit = {
  id: string; name: string; displayName?: string; order: number;
  gradeLevels?: GradeLevel[];
  subUnits: Array<{ id: string; name: string; displayName?: string; order: number }>;
};

export const fetchWrongNote = (id: string) => get<WrongNoteDetail>(`/wrong-notes/${id}`);
export const fetchDueWrongNotes = (limit?: number) =>
  get<WrongNoteCard[]>('/wrong-notes/due', limit ? { limit } : undefined);
export const fetchProblem = (id: string) => get<Problem>(`/problems/${id}`);
export const fetchProblemHint = (id: string) => get<Hint>(`/problems/${id}/hint`);
export const fetchStudySession = (id: string) => get<StudySession>(`/study-sessions/${id}`);
export const fetchSessionGuide = (id: string, perspective: string) =>
  get<SessionGuide>(`/study-sessions/${id}/guide`, { perspective });
export type ProblemSolution = {
  id: string; source: string;
  unit: string | null; subUnit: string | null;
  difficulty: string;
  body: string; concept: string | null; formula: string | null; answer: string;
  steps: Array<{
    stepIndex: number;
    stepType: 'CONCEPT' | 'PROCESS' | 'ANSWER';
    prompt: string;
    correctChoice: { choiceIndex: number; text: string } | null;
  }>;
};
export const fetchProblemSolution = (id: string) => get<ProblemSolution>(`/problems/${id}/solution`);

export const fetchCurriculum = (grade?: string) =>
  get<Unit[]>('/curriculum', grade ? { grade } : undefined);
export const fetchUnitsForUser = (grade?: string) =>
  get<Unit[]>('/curriculum/units', grade ? { grade } : undefined);

// ===== Concept Lessons (사전 개념학습) =====
export type ConceptStepKind =
  | 'HOOK' | 'CONCRETE' | 'PICTORIAL' | 'ABSTRACT'
  | 'WORKED_EXAMPLE' | 'GUIDED_PRACTICE'
  | 'RETRIEVAL' | 'MISCONCEPTION' | 'REFLECT';

export type NcertClass = 'CLASS_7' | 'CLASS_8' | 'CLASS_9' | 'CLASS_10' | 'CLASS_11' | 'CLASS_12';

export type ConceptLessonSummary = {
  id: string;
  chapterCode: string;
  ncertClass: NcertClass;
  chapterNumber: number;
  title: string;
  bigIdea: string;
  estimatedMin: number;
  cognitiveLoad: number;
  prerequisiteCodes: string[];
  unit: { id: string; name: string } | null;
  mastered: boolean;
  currentStep: number | null;
  retrievalScore: number | null;
};

export type ConceptStep = {
  id: string;
  stepIndex: number;
  kind: ConceptStepKind;
  title: string;
  body: string;
  visualType: string | null;
  visualUrl: string | null;
  visualData: any | null;   // <GraphRenderer/> JSON 파라미터 — VisualData union
  misconception: { wrongEn: string; whyEn: string; correctEn: string } | null;
  workedSteps: Array<{ math: string; narrationEn: string }> | null;
  retrievalCheck: {
    prompt: string;
    hint: string | null;
    choices: Array<{ choiceIndex: number; text: string }>;
  } | null;
  reflectPrompts: { promptsEn: string[] } | null;
};

export type ConceptLessonDetail = ConceptLessonSummary & {
  steps: ConceptStep[];
  progress: {
    currentStep: number;
    completedSteps: number[];
    masteredAt: string | null;
    retrievalScore: number | null;
  } | null;
};

export const fetchConceptLessons = (ncertClass?: NcertClass) =>
  get<ConceptLessonSummary[]>('/concept-lessons', ncertClass ? { ncertClass } : undefined);

export const fetchConceptLessonsForUnit = (unitId: string) =>
  get<ConceptLessonSummary[]>(`/concept-lessons/by-unit/${unitId}`);

export const fetchConceptLesson = (chapterCode: string) =>
  get<ConceptLessonDetail>(`/concept-lessons/${chapterCode}`);

/** Practice problems for a chapter — uses Problem.conceptLessonId 매핑 (backfill 완료).
 *  GET /concept-lessons/:code/practice-problems
 */
export type ProblemListItem = {
  id: string; source: string; unitId: string; subUnitId: string | null;
  difficulty: string; difficultyLevel?: number; body: string;
};
export const fetchPracticeProblems = (chapterCode: string) =>
  get<ProblemListItem[]>(`/concept-lessons/${chapterCode}/practice-problems`);

/** Student-uploaded problem OCR result solved through the math helper. */
export type UploadAnalysisResult = {
  extractedText: string;
  latex?: string | null;
  confidence?: number | null;
  source: 'azure-openai';
  extracted?: {
    question?: string;
    studentWork?: string | null;
    studentAnswer?: string | null;
    hasStudentWork?: boolean;
    confidence?: number;
  };
  result: import('./mathHelper').MathHelperSolveResponse;
  items?: import('./mathHelper').MathHelperOcrSolveItem[];
  savedWrongNote?: boolean;
  message?: string;
};
export const uploadProblemImage = (files: File | File[], studentAnswer?: string) => {
  const fd = new FormData();
  const selected = Array.isArray(files) ? files : [files];
  selected.forEach((file) => fd.append('file', file));
  if (studentAnswer?.trim()) fd.append('studentAnswer', studentAnswer.trim());
  return post<UploadAnalysisResult>('/math-helper/ocr-solve', fd, { isMultipart: true });
};

export const joinSchoolByCode = (code: string) =>
  post<Me>('/users/me/join-school', { code });

export type AdminSchoolRow = {
  id: string;
  name: string;
  code: string;
  joinToken: string;
  contactEmail: string | null;
  status: string;
  createdAt: string;
  teacherCount: number;
  principalCount: number;
  classCount: number;
  studentCount: number;
};

export const fetchAdminSchools = () => get<{ items: AdminSchoolRow[] }>('/admin/schools');
export const createAdminSchool = (body: { name: string; contactEmail?: string }) =>
  post<AdminSchoolRow>('/admin/schools', body);
export const createAdminPrincipal = (tenantId: string, body: { name: string; email: string }) =>
  post<{
    principal: { id: string; name: string; email: string };
    school: { id: string; name: string };
    resetLink: string;
    resetToken: string;
  }>(`/admin/schools/${tenantId}/principal`, body);

export type PrincipalOverview = {
  school: { id: string; name: string; code: string; joinToken: string };
  teacherCount: number;
  studentCount: number;
  classCount: number;
  unassignedClassCount: number;
  assignmentsPublishedLast7Days: number;
};

export type PrincipalTeacherRow = {
  id: string;
  name: string;
  email: string;
  classCount: number;
  publishedAssignmentCount: number;
};

export type PrincipalClassRow = {
  id: string;
  name: string;
  gradeLevel: string | null;
  section: string | null;
  joinCode: string | null;
  teacher: { id: string; name: string } | null;
  studentCount: number;
  publishedAssignmentCount: number;
};

export type PrincipalStudentRow = {
  id: string;
  name: string;
  email: string;
  classes: Array<{ id: string; name: string }>;
};

export type PrincipalAssignmentSummary = {
  id: string;
  title: string;
  publishedAt: string | null;
  totalMarks: number | null;
  submittedCount: number;
  totalCount: number;
};

export type PrincipalTeacherActivityClass = {
  id: string;
  name: string;
  gradeLevel: string | null;
  section: string | null;
  assignments: PrincipalAssignmentSummary[];
};

export type PrincipalAssignmentStats = {
  title: string;
  className: string;
  totalMarks: number | null;
  totalStudents: number;
  submittedCount: number;
  gradedCount: number;
  average: { marks: number; pct: number | null } | null;
  max: { marks: number; pct: number } | null;
  min: { marks: number; pct: number } | null;
  ranking: Array<{
    rank: number | null;
    studentId: string;
    name: string;
    marksScored: number | null;
    maxMarks: number | null;
    pct: number | null;
    status: string;
  }>;
};

export const fetchPrincipalOverview = () => get<PrincipalOverview>('/principal/overview');
export const regeneratePrincipalJoinToken = () =>
  post<{ joinToken: string }>('/principal/join-token/regenerate', {});
export const fetchPrincipalTeachers = () => get<PrincipalTeacherRow[]>('/principal/teachers');
export const fetchPrincipalTeacherActivity = (teacherId: string) =>
  get<PrincipalTeacherActivityClass[]>(`/principal/teachers/${teacherId}/activity`);
export const removePrincipalTeacher = (teacherId: string, options?: { keepClasses?: boolean }) =>
  del<{ ok: boolean }>(
    `/principal/teachers/${teacherId}?keepClasses=${options?.keepClasses === false ? 'false' : 'true'}`,
  );
export const fetchPrincipalClasses = () => get<PrincipalClassRow[]>('/principal/classes');
export const assignPrincipalClass = (classId: string, teacherId: string) =>
  post<PrincipalClassRow>(`/principal/classes/${classId}/assign`, { teacherId });
export const unassignPrincipalClass = (classId: string) =>
  post<PrincipalClassRow>(`/principal/classes/${classId}/unassign`);
export const fetchPrincipalStudents = (search?: string) =>
  get<PrincipalStudentRow[]>('/principal/students', search ? { search } : undefined);
export const addPrincipalStudent = (body: { classId: string; email: string }) =>
  post<{ id: string; name: string; email: string }>('/principal/students', body);
export const detachPrincipalStudent = (studentId: string) =>
  del<{ ok: boolean }>(`/principal/students/${studentId}`);
export const fetchPrincipalAssignmentStats = (assignmentId: string) =>
  get<PrincipalAssignmentStats>(`/principal/assignments/${assignmentId}/stats`);
export const impersonateTeacher = (
  teacherId: string,
  source: 'principal' | 'admin' = 'principal',
) =>
  post<{ accessToken: string; teacher: { id: string; name: string; email: string } }>(
    source === 'admin'
      ? `/admin/review/impersonate/${teacherId}`
      : `/principal/impersonate/${teacherId}`,
  );

