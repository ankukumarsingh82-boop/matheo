import { tokens } from '../api';
import type { WorksheetDraft } from '../queries';
import { formatWorksheetApiError, WORKSHEET_API_UNREACHABLE_MESSAGE } from './worksheet-api-error';

export { formatWorksheetApiError, WORKSHEET_API_UNREACHABLE_MESSAGE };

const API_BASE = (import.meta as any).env?.VITE_API_BASE_URL ?? '/api/v1';

export type WorksheetExtractStreamEvent =
  | { type: 'stage'; node: string; stage: string }
  | { type: 'heartbeat'; stage: string }
  | { type: 'question_setup_result'; data: unknown }
  | { type: 'worksheet_draft_result'; data: WorksheetDraft }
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
  try {
    const lang = localStorage.getItem('mathema.lang');
    if (lang === 'en' || lang === 'hi') headers.set('Accept-Language', lang);
  } catch {
    // ignore
  }
  return headers;
}

async function readResponseError(res: Response): Promise<string> {
  const text = await res.text();
  if (!text) return formatWorksheetApiError(res.statusText, res.status);
  try {
    const data = JSON.parse(text);
    const message = data?.error?.message ?? data?.message;
    if (Array.isArray(message)) return formatWorksheetApiError(message.join('; '), res.status);
    if (typeof message === 'string') return formatWorksheetApiError(message, res.status);
  } catch {
    // fall through
  }
  return formatWorksheetApiError(text, res.status);
}

export async function readNdjsonStream<T>(
  response: Response,
  onEvent?: (event: WorksheetExtractStreamEvent) => void,
): Promise<T> {
  if (!response.ok || !response.body) {
    throw new Error(await readResponseError(response));
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: T | undefined;

  const handleLine = (line: string) => {
    const event = JSON.parse(line) as WorksheetExtractStreamEvent;
    onEvent?.(event);
    if (event.type === 'error') throw new Error(event.message);
    if (event.type === 'worksheet_draft_result') {
      result = event.data as T;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) handleLine(trimmed);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) handleLine(buffer.trim());
  if (result === undefined) throw new Error('Stream ended without a worksheet result');
  return result;
}

export async function uploadAndExtractWorksheet(
  classId: string,
  formData: FormData,
  opts: {
    onProgress?: (message: string) => void;
    onEvent?: (event: WorksheetExtractStreamEvent) => void;
  } = {},
): Promise<WorksheetDraft> {
  const send = () =>
    fetch(`${API_BASE}/teacher/classes/${classId}/worksheets/upload/extract-stream`, {
      method: 'POST',
      headers: buildHeaders(),
      body: formData,
    });

  let response: Response;
  try {
    response = await send();
  } catch (error) {
    throw new Error(
      formatWorksheetApiError(error instanceof Error ? error.message : 'Failed to fetch'),
    );
  }
  if (response.status === 401) {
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
    try {
      response = await send();
    } catch (error) {
      throw new Error(
        formatWorksheetApiError(error instanceof Error ? error.message : 'Failed to fetch'),
      );
    }
  }

  return readNdjsonStream<WorksheetDraft>(response, (event) => {
    opts.onEvent?.(event);
    if (event.type === 'stage' || event.type === 'heartbeat') {
      opts.onProgress?.(event.stage);
    }
  });
}
