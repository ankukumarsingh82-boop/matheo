import { api, post, postStream, patch } from './api';
import type { MathHelperSolveResponse } from './mathHelper';

// ===== Wrong Notes =====
export const updateWrongNoteStatus = (id: string, status: 'PENDING' | 'ANALYZING' | 'MASTERED') =>
  patch<{ id: string; status: string }>(`/wrong-notes/${id}/status`, { status });

export type ReviewQuality = 'AGAIN' | 'HARD' | 'GOOD' | 'EASY';
export const reviewWrongNote = (id: string, quality: ReviewQuality) =>
  post<{
    id: string; easinessFactor: number; repetitionCount: number;
    intervalDays: number; nextReviewAt: string | null; lapsed: boolean; autoMastered: boolean;
  }>(`/wrong-notes/${id}/review`, { quality });

export const createWrongNote = (body: { problemId: string; errorType: string; insight?: string; studentAnswer?: string }) =>
  post<{ id: string | null; savedWrongNote?: boolean; message?: string; result?: MathHelperSolveResponse }>('/wrong-notes', body);

export const createWrongNoteStream = (
  body: { problemId: string; errorType: string; insight?: string; studentAnswer?: string },
  onStage?: (stage: string, node?: string) => void,
) => postStream<{ id: string | null; savedWrongNote?: boolean; message?: string; result?: MathHelperSolveResponse }>('/wrong-notes/stream', body, { onStage });

export type ManualWrongNoteInput = {
  question?: string;
  answer?: string;
  studentAnswer?: string;
  insight?: string;
  errorType: string;
  image?: File | null;
};

export async function createManualWrongNote(input: ManualWrongNoteInput) {
  const fd = new FormData();
  fd.append('errorType', input.errorType);
  if (input.question?.trim()) fd.append('question', input.question.trim());
  if (input.answer?.trim()) fd.append('answer', input.answer.trim());
  if (input.studentAnswer?.trim()) fd.append('studentAnswer', input.studentAnswer.trim());
  if (input.insight?.trim()) fd.append('insight', input.insight.trim());
  if (input.image) fd.append('image', input.image);
  const r = await api.post('/wrong-notes/manual', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  return r.data.data as { id: string; savedWrongNote?: boolean; message?: string };
}

export type WrongNoteUploadResponse = {
  ok: boolean;
  message?: string;
  ocr?: { text?: string; latex?: string | null; confidence?: number | null; source?: string };
  extracted?: { question?: string; studentWork?: string | null; studentAnswer?: string | null; hasStudentWork?: boolean; confidence?: number };
  result?: MathHelperSolveResponse;
  savedWrongNote?: boolean;
};

async function uploadFormFile<T>(url: string, field: 'image' | 'pdf', files: File[]): Promise<T> {
  const fd = new FormData();
  files.forEach((file) => fd.append(field, file));
  const r = await api.post(url, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  return r.data.data as T;
}

export const uploadWrongNotePhoto = (files: File[]) =>
  uploadFormFile<WrongNoteUploadResponse>('/wrong-notes/upload-photo', 'image', files);

export const uploadWrongNotePdf = (files: File[]) =>
  uploadFormFile<WrongNoteUploadResponse>('/wrong-notes/upload-pdf', 'pdf', files);

export const uploadWrongNotePhotoStream = (files: File[], onStage?: (stage: string, node?: string) => void) =>
  uploadFormFileStream<WrongNoteUploadResponse>('/wrong-notes/upload-photo-stream', 'image', files, onStage);

export const uploadWrongNotePdfStream = (files: File[], onStage?: (stage: string, node?: string) => void) =>
  uploadFormFileStream<WrongNoteUploadResponse>('/wrong-notes/upload-pdf-stream', 'pdf', files, onStage);

async function uploadFormFileStream<T>(url: string, field: 'image' | 'pdf', files: File[], onStage?: (stage: string, node?: string) => void): Promise<T> {
  const fd = new FormData();
  files.forEach((file) => fd.append(field, file));
  return postStream<T>(url, fd, { isMultipart: true, onStage });
}

// ===== Study Sessions =====
export const startStudySession = (body: { unitId: string; sessionNumber?: number; totalSessions?: number }) =>
  post<{ id: string; unitId: string; currentStep: number }>('/study-sessions/start', body);

export const startStudySessionFromProblem = (problemId: string) =>
  post<{ id: string; unitId: string; currentStep: number; focusProblemId: string }>(
    `/study-sessions/start-from-problem/${problemId}`, {},
  );

export type ExamStepAnswerResponse = {
  id: string;
  isCorrect: boolean;
  choice: {
    id: string; choiceIndex: number; text: string; isCorrect: boolean;
    distractorType: string | null; rationale: string | null;
  } | null;
};
export const submitExamStepAnswer = (resultId: string, body: {
  problemId: string; choiceId: string; stepIndex: number; durationSec: number; confidence?: number;
}) => post<ExamStepAnswerResponse>(`/mock-exams/results/${resultId}/answer`, body);

export const finalizeExam = (resultId: string) =>
  post<{ id: string; score: number; grade: number; percentile: number; durationMin: number }>(
    `/mock-exams/results/${resultId}/finalize`, {},
  );

export type StudyAnswerResponse = {
  id: string;
  isCorrect: boolean;
  isRetry?: boolean;
  choice?: {
    id: string;
    text: string;
    isCorrect: boolean;
    distractorType?: 'CONCEPT_CONFUSION' | 'CALC_ERROR' | 'PROCESS_SKIP' | 'TIME_PRESSURE_GUESS' | null;
    rationale?: string | null;
  };
};
export const submitStudyAnswer = (
  sessionId: string,
  body: {
    problemId: string; answer: string; durationSec: number;
    confidence?: number; stepIndex?: number; choiceId?: string;
  },
) => post<StudyAnswerResponse>(`/study-sessions/${sessionId}/answer`, body);

export const advanceStudyStep = (sessionId: string) =>
  post<{ id: string; currentStep: number }>(`/study-sessions/${sessionId}/next`);

export const endStudySession = (sessionId: string) =>
  post<{ id: string; endedAt: string }>(`/study-sessions/${sessionId}/end`);

// ===== Mock Exams =====
export type ExamProblem = {
  id: string; source: string; difficulty: string; body: string;
  formula: string | null; hint: string | null; imageUrl: string | null;
  // 객관식 3단계 (CONCEPT/PROCESS/ANSWER)
  steps?: Array<{
    id: string; stepIndex: number; stepType: 'CONCEPT' | 'PROCESS' | 'ANSWER';
    prompt: string;
    choices: Array<{ id: string; choiceIndex: number; text: string }>;
  }>;
};
export type ExamPackage = {
  resultId: string | null; name: string; totalMinutes: number; problems: ExamProblem[];
};

export const startRecommendedExam = () =>
  post<ExamPackage>('/mock-exams/recommended/start');

export const startTypedExam = (kind: 'mini' | 'wrong-redo' | 'real') =>
  post<ExamPackage>(`/mock-exams/types/${kind}/start`);

export const submitExamResult = (
  resultId: string,
  body: {
    answers: Array<{
      problemId: string; answer: string; durationSec: number;
      confidence?: number; choiceIds?: string[];
    }>;
  },
) => post<{ id: string; score: number; grade: number; percentile: number; durationMin: number }>(
  `/mock-exams/results/${resultId}/submit`, body,
);
