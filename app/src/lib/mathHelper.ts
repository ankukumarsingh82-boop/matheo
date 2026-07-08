import { del, get, patch, post, postStream } from './api';

export type MathHelperSolveRequest = {
  classLevel?: number;
  question: string;
  studentAnswer?: string;
};

export type MathHelperSolveResponse = {
  detected: {
    classLevel: number;
    chapter: string;
    topic: string;
    chapterCode?: string | null;
    topicCode?: string | null;
    concepts: string[];
    conceptCodes: string[];
  };
  answer: string;
  isStudentCorrect?: boolean | null;
  steps: string[];
  explanation: string;
  personalizedLearning?: string | null;
  mistakeDiagnosis?: string | null;
  markingScheme?: Record<string, unknown> | null;
  stepwiseMarking?: {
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
  hints: string[];
  nextPractice: string[];
  verification: {
    isVerified: boolean;
    method: string;
    issues: string[];
    confidence: number;
    verifiedAnswer?: string | null;
    attempts: number;
    caution?: string | null;
  };
  savedWrongNote?: boolean;
};

export type TutorChatResponse = {
  text: string;
  sessionId?: string | null;
  raw?: unknown;
};

export type MathHelperOcrSolveResponse = {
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
  result: MathHelperSolveResponse;
  items?: MathHelperOcrSolveItem[];
  savedWrongNote?: boolean;
  message?: string;
};

export type MathHelperOcrSolveItem = {
  index?: number;
  extracted?: MathHelperOcrSolveResponse['extracted'];
  result: MathHelperSolveResponse;
  savedWrongNote?: boolean;
  message?: string;
};

export type MathHelperAssessmentQuestion = {
  questionId: string;
  source: string;
  classLevel: number;
  chapterCode?: string | null;
  topicCode?: string | null;
  conceptCodes: string[];
  difficultyLevel: number;
  difficultyTag?: 'easy' | 'medium' | 'difficult' | string | null;
  estimatedTimeSec: number;
  questionType: string;
  options?: string[] | null;
  body: string;
  answer?: string | null;
  hints: string[];
  solution?: Record<string, unknown> | null;
  adaptiveReason?: string | null;
};

export type OfflineMathHelperRequestType = 'SOLVE' | 'OCR_SOLVE';
export type OfflineMathHelperRequestStatus = 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';

export type OfflineMathHelperRequest = {
  id: string;
  requestType: OfflineMathHelperRequestType;
  status: OfflineMathHelperRequestStatus;
  classLevel: number | null;
  question: string | null;
  studentAnswer: string | null;
  uploadCount: number;
  uploadNames: string[];
  result: MathHelperSolveResponse | MathHelperOcrSolveResponse | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  viewedAt: string | null;
};

export type MathHelperAssessmentResponse = {
  assessmentType: string;
  title: string;
  classLevel?: number | null;
  chapterCode?: string | null;
  durationMinutes: number;
  questionCount: number;
  adaptiveBasis: Record<string, unknown>;
  revisionFocus: string[];
  questions: MathHelperAssessmentQuestion[];
};

export type CustomQuestionPaper = {
  id: string;
  title: string;
  questionCount: number;
  durationMinutes: number;
  createdAt: string;
  updatedAt: string;
  questions: Array<{
    id: string;
    addedAt: string;
    sourceAssessment?: string | null;
    sourceType?: string | null;
    question: MathHelperAssessmentQuestion;
  }>;
};

export type MathHelperChapter = {
  classLevel: number;
  chapterNumber: number;
  chapterCode: string;
  titleEn: string;
  titleHi?: string | null;
};

export type AssessmentDifficulty = 'easy' | 'medium' | 'difficult';
export type AssessmentQuestionType = 'MCQ' | 'FREE_RESPONSE';

export const solveMathHelper = (body: MathHelperSolveRequest) =>
  post<MathHelperSolveResponse>('/math-helper/solve', body);

export const solveMathHelperStream = (body: MathHelperSolveRequest, onStage?: (stage: string, node?: string) => void) =>
  postStream<MathHelperSolveResponse>('/math-helper/solve-stream', body, { onStage });

export const queueOfflineSolveMathHelper = (body: MathHelperSolveRequest) =>
  post<{ id: string; status: OfflineMathHelperRequestStatus }>('/math-helper/offline/solve', body);

export const askTutorAboutSolution = (body: {
  message: string;
  question: string;
  solveResult: MathHelperSolveResponse;
  sessionId?: string | null;
}) => post<TutorChatResponse>('/math-helper/tutor-chat', body);

export const ocrSolveMathHelper = (body: { files: File[]; classLevel?: number; studentAnswer?: string }) => {
  const fd = new FormData();
  body.files.forEach((file) => fd.append('file', file));
  if (body.classLevel) fd.append('classLevel', String(body.classLevel));
  if (body.studentAnswer?.trim()) fd.append('studentAnswer', body.studentAnswer.trim());
  return post<MathHelperOcrSolveResponse>('/math-helper/ocr-solve', fd, { isMultipart: true });
};

export const ocrSolveMathHelperStream = (
  body: { files: File[]; classLevel?: number; studentAnswer?: string },
  onStage?: (stage: string, node?: string) => void,
  onItemResult?: (item: MathHelperOcrSolveItem) => void,
) => {
  const fd = new FormData();
  body.files.forEach((file) => fd.append('file', file));
  if (body.classLevel) fd.append('classLevel', String(body.classLevel));
  if (body.studentAnswer?.trim()) fd.append('studentAnswer', body.studentAnswer.trim());
  return postStream<MathHelperOcrSolveResponse>('/math-helper/ocr-solve-stream', fd, {
    isMultipart: true,
    onStage,
    onEvent: (event) => {
      if (event.type === 'item_result') onItemResult?.(event.data as MathHelperOcrSolveItem);
    },
  });
};

export const queueOfflineOcrSolveMathHelper = (body: { files: File[]; classLevel?: number; studentAnswer?: string }) => {
  const fd = new FormData();
  body.files.forEach((file) => fd.append('file', file));
  if (body.classLevel) fd.append('classLevel', String(body.classLevel));
  if (body.studentAnswer?.trim()) fd.append('studentAnswer', body.studentAnswer.trim());
  return post<{ id: string; status: OfflineMathHelperRequestStatus }>('/math-helper/offline/ocr-solve', fd, { isMultipart: true });
};

export const fetchOfflineMathHelperRequests = () =>
  get<OfflineMathHelperRequest[]>('/math-helper/offline-requests');

export const markOfflineMathHelperRequestViewed = (requestId: string) =>
  patch<{ id: string; viewedAt: string | null }>(`/math-helper/offline-requests/${requestId}/viewed`);

export const removeOfflineMathHelperRequest = (requestId: string) =>
  del<{ removed: boolean; id: string }>(`/math-helper/offline-requests/${requestId}`);

export const generateChapterTest = (body: {
  classLevel?: number;
  chapterCode?: string;
  chapter?: string;
  questionCount?: number;
  difficulty?: AssessmentDifficulty;
  questionType?: AssessmentQuestionType;
}) => post<MathHelperAssessmentResponse>('/math-helper/assessments/chapter-test', body);

export const generateWeeklyAssessment = (body: {
  classLevel?: number;
  questionCount?: number;
  difficulty?: AssessmentDifficulty;
  questionType?: AssessmentQuestionType;
}) =>
  post<MathHelperAssessmentResponse>('/math-helper/assessments/weekly', body);

export type AssessmentSessionQuestion = {
  id: string;
  questionIndex: number;
  questionId: string;
  questionType: string;
  body: string;
  options?: string[] | null;
  difficultyLevel: number;
  conceptCodes: string[];
  estimatedTimeSec: number;
  problemId?: string | null;
};

export type AssessmentSessionResponse = {
  sessionId: string;
  assessmentType: string;
  title: string;
  classLevel?: number | null;
  chapterCode?: string | null;
  durationMinutes: number;
  questionCount: number;
  adaptiveBasis: Record<string, unknown>;
  revisionFocus: unknown;
  status: string;
  timeLimitSec: number;
  timedMode: boolean;
  insufficientData?: boolean;
  startedAt?: string | null;
  submittedAt?: string | null;
  questions: AssessmentSessionQuestion[];
  result?: AssessmentResultPayload | null;
};

export type AssessmentAnswerResponse = {
  attemptId: string;
  isCorrect: boolean;
  attemptNo: number;
  maxAttempts: number;
  locked: boolean;
  hintUsed?: boolean;
  hintTier?: string | null;
  solutionReveal?: unknown;
  correctOptionIndex?: number;
  correctOptionLetter?: string;
  stepwiseMarking?: MathHelperSolveResponse['stepwiseMarking'];
  markingFeedback?: string | null;
  basicFeedback?: string;
};

export type AssessmentResultPayload = {
  id: string;
  sessionId: string;
  score: number;
  maxScore: number;
  accuracyPct: number;
  durationSec: number;
  overTimeSec: number;
  questionsAttempted: number;
  questionsSkipped: number;
  easyCorrect: number;
  mediumCorrect: number;
  hardCorrect: number;
  conceptScores: Record<string, number>;
  errorBreakdown: Record<string, number>;
  firstAttemptScore: number;
  bestScore: number;
  gradedAt: string;
};

export type AssessmentResultDetail = {
  sessionId: string;
  assessmentType: string;
  title: string;
  chapterCode?: string | null;
  status: string;
  result: AssessmentResultPayload;
  breakdown: Array<{
    questionIndex: number;
    questionType: string;
    conceptCodes: string[];
    isCorrect: boolean;
    skipped: boolean;
    errorCodes: string[];
    hintsUsed?: number;
    pointsAwarded?: number;
    hintPenaltyApplied?: boolean;
  }>;
};

export const createChapterTestSession = (body: {
  classLevel?: number;
  chapterCode?: string;
  chapter?: string;
  questionCount?: number;
  difficulty?: AssessmentDifficulty;
  questionType?: AssessmentQuestionType;
}) => post<AssessmentSessionResponse>('/assessments/sessions/chapter-test', body);

export const createWeeklyTestSession = (body: {
  classLevel?: number;
  questionCount?: number;
  difficulty?: AssessmentDifficulty;
  questionType?: AssessmentQuestionType;
}) => post<AssessmentSessionResponse>('/assessments/sessions/weekly', body);

export const fetchAssessmentSession = (sessionId: string) =>
  get<AssessmentSessionResponse>(`/assessments/sessions/${sessionId}`);

export const startAssessmentSession = (sessionId: string) =>
  patch<AssessmentSessionResponse>(`/assessments/sessions/${sessionId}/start`);

export const submitAssessmentAnswer = (
  sessionId: string,
  body: {
    questionIndex: number;
    choiceIndex?: number;
    studentWork?: string;
    durationSec?: number;
    confidence?: number;
    skipped?: boolean;
    markedForReview?: boolean;
  },
) => post<AssessmentAnswerResponse>(`/assessments/sessions/${sessionId}/answer`, body);

export const submitAssessmentAnswerWithFiles = (
  sessionId: string,
  body: {
    files: File[];
    questionIndex: number;
    studentWork?: string;
    durationSec?: number;
    confidence?: number;
    markedForReview?: boolean;
    hintsUsed?: number;
  },
) => {
  const fd = new FormData();
  body.files.forEach((file) => fd.append('file', file));
  fd.append('questionIndex', String(body.questionIndex));
  if (body.durationSec != null) fd.append('durationSec', String(body.durationSec));
  if (body.studentWork?.trim()) fd.append('studentWork', body.studentWork.trim());
  if (body.confidence != null) fd.append('confidence', String(body.confidence));
  if (body.markedForReview) fd.append('markedForReview', 'true');
  if (body.hintsUsed != null) fd.append('hintsUsed', String(body.hintsUsed));
  return post<AssessmentAnswerResponse>(`/assessments/sessions/${sessionId}/answer-upload`, fd, { isMultipart: true });
};

export type AssessmentHintResponse = {
  hint: string;
  hintNo: number;
  hintsUsed: number;
  maxHints: number;
  penaltyNote: string;
};

export const requestAssessmentHint = (sessionId: string, questionIndex: number) =>
  post<AssessmentHintResponse>(`/assessments/sessions/${sessionId}/hint`, { questionIndex });

export const submitAssessmentSession = (
  sessionId: string,
  body: {
    durationSec?: number;
    descriptiveAnswers?: Array<{
      questionIndex: number;
      studentWork?: string;
      hintsUsed?: number;
      durationSec?: number;
    }>;
  } = {},
) => post<AssessmentResultDetail>(`/assessments/sessions/${sessionId}/submit`, body);

export const fetchAssessmentResult = (sessionId: string) =>
  get<AssessmentResultDetail>(`/assessments/sessions/${sessionId}/result`);

export const recordAssessmentEvent = (
  sessionId: string,
  body: { eventType: string; payload?: Record<string, unknown> },
) => post(`/assessments/sessions/${sessionId}/events`, body);

export const editAssessmentQuestion = (body: {
  question: MathHelperAssessmentQuestion;
  instruction: string;
}) => post<MathHelperAssessmentQuestion>('/math-helper/assessments/question-edit', body);

export const fetchMathHelperChapters = () =>
  get<MathHelperChapter[]>('/math-helper/curriculum/chapters');

export const fetchCustomQuestionPaper = () =>
  get<CustomQuestionPaper>('/math-helper/custom-paper');

export const addQuestionToCustomPaper = (body: {
  question: MathHelperAssessmentQuestion;
  assessmentTitle?: string;
  sourceType?: string;
}) => post<{ added: boolean; reason?: string; paperId: string; itemId: string }>('/math-helper/custom-paper/questions', body);

export const clearCustomQuestionPaper = () =>
  del<{ cleared: boolean; paperId: string; deletedCount: number }>('/math-helper/custom-paper');
