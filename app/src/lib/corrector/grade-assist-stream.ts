import { tokens } from '../api';
import type { GradeAssistQuestionSetup } from '../grade-assist/types';
import type { CandidateMarkResult } from '../../types/wizard';

const API_BASE = (import.meta as any).env?.VITE_API_BASE_URL ?? '/api/v1';

export type GradeAssistExtractEvent =
  | { type: 'stage'; node: string; stage: string }
  | { type: 'heartbeat'; stage: string }
  | { type: 'question_setup_result'; data: GradeAssistQuestionSetup }
  | { type: 'error'; message: string };

export type GradeAssistMarkEvent =
  | { type: 'stage'; node: string; stage: string }
  | { type: 'heartbeat'; stage: string }
  | { type: 'item_result'; data: unknown }
  | { type: 'candidate_result'; data: CandidateMarkResult }
  | { type: 'batch_result'; data: { candidates: CandidateMarkResult[] } }
  | { type: 'error'; message: string };

function deviceId(): string {
  try {
    const key = 'mathema.device';
    const current = sessionStorage.getItem(key);
    if (current) return current;
    const next = crypto.randomUUID();
    sessionStorage.setItem(key, next);
    return next;
  } catch {
    return `device-${Math.random().toString(36).slice(2)}`;
  }
}

function buildHeaders(): Headers {
  const headers = new Headers();
  const token = tokens.get();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  headers.set('X-Device-Id', deviceId());
  return headers;
}

async function readResponseError(res: Response): Promise<string> {
  const text = await res.text();
  if (!text) return res.statusText;
  try {
    const data = JSON.parse(text);
    const message = data?.error?.message ?? data?.message;
    if (Array.isArray(message)) return message.join('; ');
    if (typeof message === 'string') return message;
  } catch {
    // fall through
  }
  return text;
}

async function refreshAndRetry(send: () => Promise<Response>): Promise<Response> {
  let response = await send();
  if (response.status !== 401) return response;

  const refreshToken = tokens.getRefresh();
  if (!refreshToken) throw new Error('Your session has expired. Please log in again.');

  const refresh = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Id': deviceId(),
    },
    body: JSON.stringify({ refreshToken }),
  });
  if (!refresh.ok) throw new Error('Your session has expired. Please log in again.');

  const payload = await refresh.json();
  tokens.set(payload.data.accessToken, payload.data.refreshToken);
  return send();
}

async function readNdjsonStream<TEvent extends { type: string }>(
  response: Response,
  onEvent?: (event: TEvent) => void,
): Promise<void> {
  if (!response.ok || !response.body) {
    throw new Error(await readResponseError(response));
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const handleLine = (line: string) => {
    const event = JSON.parse(line) as TEvent;
    onEvent?.(event);
    if (event.type === 'error' && 'message' in event && typeof event.message === 'string') {
      throw new Error(event.message);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      handleLine(line);
    }
  }

  if (buffer.trim()) {
    handleLine(buffer);
  }
}

export async function fetchGradeAssistHealth(classId: string): Promise<{ status?: string }> {
  const response = await refreshAndRetry(() =>
    fetch(`${API_BASE}/teacher/classes/${classId}/grade-assist/health`, {
      headers: buildHeaders(),
    }),
  );
  if (!response.ok) throw new Error(await readResponseError(response));
  const payload = await response.json();
  return payload.data ?? payload;
}

export async function extractGradeAssistQuestions(
  classId: string,
  file: File,
  opts: {
    onProgress?: (message: string) => void;
    onEvent?: (event: GradeAssistExtractEvent) => void;
  } = {},
): Promise<GradeAssistQuestionSetup> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await refreshAndRetry(() =>
    fetch(`${API_BASE}/teacher/classes/${classId}/grade-assist/extract-stream`, {
      method: 'POST',
      headers: buildHeaders(),
      body: formData,
    }),
  );

  let setup: GradeAssistQuestionSetup | undefined;

  await readNdjsonStream<GradeAssistExtractEvent>(response, (event) => {
    opts.onEvent?.(event);
    if (event.type === 'stage' || event.type === 'heartbeat') {
      opts.onProgress?.(event.stage);
    }
    if (event.type === 'question_setup_result') {
      setup = event.data;
    }
  });

  if (!setup?.questions?.length) {
    throw new Error('No questions detected in the uploaded file.');
  }
  return setup;
}

export async function markGradeAssistCandidates(
  classId: string,
  formData: FormData,
  opts: {
    onProgress?: (message: string) => void;
    onEvent?: (event: GradeAssistMarkEvent) => void;
  } = {},
): Promise<CandidateMarkResult[]> {
  const response = await refreshAndRetry(() =>
    fetch(`${API_BASE}/teacher/classes/${classId}/grade-assist/mark-stream`, {
      method: 'POST',
      headers: buildHeaders(),
      body: formData,
    }),
  );

  const results: CandidateMarkResult[] = [];

  await readNdjsonStream<GradeAssistMarkEvent>(response, (event) => {
    opts.onEvent?.(event);
    if (event.type === 'stage' || event.type === 'heartbeat') {
      opts.onProgress?.(event.stage);
    }
    if (event.type === 'candidate_result' && event.data) {
      results.push(event.data);
    }
    if (event.type === 'batch_result' && event.data?.candidates?.length) {
      results.splice(0, results.length, ...event.data.candidates);
    }
  });

  if (!results.length) {
    throw new Error('No grading results returned.');
  }
  return results;
}
