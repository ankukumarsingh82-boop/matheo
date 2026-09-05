import axios, { AxiosError, AxiosRequestConfig } from 'axios';
import { notifySessionExpired } from './auth-session';

const API_BASE = (import.meta as any).env?.VITE_API_BASE_URL ?? '/api/v1';

function isAuthEndpoint(url?: string): boolean {
  if (!url) return false;
  return /\/auth\//.test(url);
}

/** Auth login /users/me must not hang forever when the API is cold-starting. */
export const AUTH_REQUEST_TIMEOUT_MS = 20_000;
export const LOGIN_BUSY_MESSAGE = 'Server is busy, wait a few seconds and try again.';

export function isRequestTimeoutError(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  return error.code === 'ECONNABORTED' || /timeout/i.test(error.message);
}

export function isTooManyRequestsError(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 429;
}

export function isUnauthorizedSessionError(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  return status === 401 || status === 403;
}

export function retryAfterDelayMs(error: unknown, fallbackMs = 2000): number {
  if (!axios.isAxiosError(error)) return fallbackMs;
  const raw = error.response?.headers?.['retry-after'] ?? error.response?.headers?.['Retry-After'];
  if (raw == null || raw === '') return fallbackMs;
  const asNum = Number(raw);
  if (Number.isFinite(asNum) && asNum >= 0) {
    // Nest throttler may send remaining ms (> typical Retry-After seconds).
    return asNum > 120 ? asNum : asNum * 1000;
  }
  const dateMs = Date.parse(String(raw));
  if (!Number.isNaN(dateMs)) return Math.max(0, dateMs - Date.now());
  return fallbackMs;
}

export const api = axios.create({
  baseURL: API_BASE,
  withCredentials: false,
});

const TOKEN_KEY = 'mathema.access';
const REFRESH_KEY = 'mathema.refresh';
const PRINCIPAL_ACCESS_KEY = 'mathema.principal.access';
const PRINCIPAL_REFRESH_KEY = 'mathema.principal.refresh';
const IMPERSONATING_KEY = 'mathema.impersonating';
const IMPERSONATION_RETURN_KEY = 'mathema.impersonation.return';
const IMPERSONATION_KIND_KEY = 'mathema.impersonation.kind';
const DEFAULT_IMPERSONATION_RETURN = '/app/principal';
const DEVICE_ID_KEY = 'mathema.device';
const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please log in again to continue.';
let memoryDeviceId: string | null = null;

function createDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `device-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function readStorage(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage: Storage, key: string, value: string) {
  try {
    storage.setItem(key, value);
  } catch {
    // ignore quota / private-mode failures
  }
}

function removeStorage(storage: Storage, key: string) {
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

/** Survives tab close. Migrates a leftover sessionStorage value once. */
function readPersistentToken(key: string): string | null {
  const local = readStorage(localStorage, key);
  if (local) return local;
  const session = readStorage(sessionStorage, key);
  if (session) {
    writeStorage(localStorage, key, session);
    removeStorage(sessionStorage, key);
    return session;
  }
  return null;
}

function writePersistentToken(key: string, value: string) {
  writeStorage(localStorage, key, value);
  removeStorage(sessionStorage, key);
}

function clearPersistentToken(key: string) {
  removeStorage(sessionStorage, key);
  removeStorage(localStorage, key);
}

function readSessionToken(key: string): string | null {
  return readStorage(sessionStorage, key);
}

function writeSessionToken(key: string, value: string) {
  writeStorage(sessionStorage, key, value);
}

function clearSessionToken(key: string) {
  removeStorage(sessionStorage, key);
}

function getDeviceId(): string {
  if (memoryDeviceId) return memoryDeviceId;
  const current = readPersistentToken(DEVICE_ID_KEY);
  if (current) {
    memoryDeviceId = current;
    return current;
  }
  const next = createDeviceId();
  writePersistentToken(DEVICE_ID_KEY, next);
  memoryDeviceId = next;
  return next;
}

export const tokens = {
  get: () => readPersistentToken(TOKEN_KEY),
  getRefresh: () => readPersistentToken(REFRESH_KEY),
  set: (a: string, r?: string | null) => {
    writePersistentToken(TOKEN_KEY, a);
    if (r) writePersistentToken(REFRESH_KEY, r);
    else clearPersistentToken(REFRESH_KEY);
  },
  clear: () => {
    clearPersistentToken(TOKEN_KEY);
    clearPersistentToken(REFRESH_KEY);
  },
};

export type ImpersonationKind = 'admin' | 'principal';

export function isImpersonating() {
  return readSessionToken(IMPERSONATING_KEY) === '1';
}

export function impersonationKind(): ImpersonationKind {
  return readSessionToken(IMPERSONATION_KIND_KEY) === 'admin' ? 'admin' : 'principal';
}

export function startImpersonation(
  accessToken: string,
  opts?: { returnPath?: string; kind?: ImpersonationKind },
) {
  const currentAccess = tokens.get();
  const currentRefresh = tokens.getRefresh();
  if (currentAccess) writeSessionToken(PRINCIPAL_ACCESS_KEY, currentAccess);
  if (currentRefresh) writeSessionToken(PRINCIPAL_REFRESH_KEY, currentRefresh);
  writeSessionToken(IMPERSONATING_KEY, '1');
  writeSessionToken(IMPERSONATION_RETURN_KEY, opts?.returnPath ?? DEFAULT_IMPERSONATION_RETURN);
  writeSessionToken(IMPERSONATION_KIND_KEY, opts?.kind ?? 'principal');
  tokens.set(accessToken, null);
}

export function stopImpersonation(): {
  accessToken: string;
  refreshToken: string;
  returnPath: string;
} | null {
  const access = readSessionToken(PRINCIPAL_ACCESS_KEY);
  const refresh = readSessionToken(PRINCIPAL_REFRESH_KEY);
  const returnPath = readSessionToken(IMPERSONATION_RETURN_KEY) || DEFAULT_IMPERSONATION_RETURN;
  clearSessionToken(PRINCIPAL_ACCESS_KEY);
  clearSessionToken(PRINCIPAL_REFRESH_KEY);
  clearSessionToken(IMPERSONATING_KEY);
  clearSessionToken(IMPERSONATION_RETURN_KEY);
  clearSessionToken(IMPERSONATION_KIND_KEY);
  if (!access || !refresh) return null;
  tokens.set(access, refresh);
  return { accessToken: access, refreshToken: refresh, returnPath };
}

function restoreImpersonationSession() {
  const restored = stopImpersonation();
  if (restored && typeof window !== 'undefined') {
    window.location.replace(restored.returnPath);
    return true;
  }
  tokens.clear();
  notifySessionExpired();
  return false;
}

api.interceptors.request.use((cfg) => {
  const t = tokens.get();
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  cfg.headers['X-Device-Id'] = getDeviceId();
  // 현재 i18n 언어를 매 요청마다 자동 첨부
  try {
    const lang = localStorage.getItem('mathema.lang');
    if (lang === 'en' || lang === 'hi') {
      cfg.headers['Accept-Language'] = lang;
    }
  } catch { /* ignore */ }
  return cfg;
});

let isRefreshing = false;
let pending: Array<(t: string) => void> = [];

api.interceptors.response.use(
  (r) => r,
  async (err: AxiosError) => {
    const original = err.config as AxiosRequestConfig & { _retry?: boolean };
    if (err.response?.status === 401 && isImpersonating()) {
      restoreImpersonationSession();
      return Promise.reject(err);
    }
    if (
      err.response?.status === 401
      && !original?._retry
      && tokens.getRefresh()
      && !isAuthEndpoint(original?.url)
    ) {
      if (isRefreshing) {
        return new Promise((resolve) => {
          pending.push((t) => {
            original.headers!.Authorization = `Bearer ${t}`;
            resolve(api(original));
          });
        });
      }
      original._retry = true;
      isRefreshing = true;
      try {
        const { data } = await axios.post(`${API_BASE}/auth/refresh`, {
          refreshToken: tokens.getRefresh(),
        }, {
          headers: {
            'X-Device-Id': getDeviceId(),
          },
        });
        const access = data.data.accessToken;
        const refresh = data.data.refreshToken;
        tokens.set(access, refresh);
        pending.forEach((fn) => fn(access));
        pending = [];
        original.headers!.Authorization = `Bearer ${access}`;
        return api(original);
      } catch (e) {
        tokens.clear();
        notifySessionExpired();
        return Promise.reject(e);
      } finally {
        isRefreshing = false;
      }
    }
    return Promise.reject(err);
  },
);

// 백엔드는 { data, meta? } 로 감싸므로 unwrap 하는 helper
export async function get<T>(
  url: string,
  params?: any,
  config?: AxiosRequestConfig,
): Promise<T> {
  const r = await api.get(url, { params, ...config });
  return r.data.data as T;
}
export async function post<T>(
  url: string,
  body?: any,
  _opts?: { isMultipart?: boolean; timeout?: number },
): Promise<T> {
  const r = await api.post(url, body, {
    timeout: _opts?.timeout,
  });
  return r.data.data as T;
}
export async function del<T>(url: string): Promise<T> {
  const r = await api.delete(url);
  return r.data.data as T;
}

export type StreamEvent<T> =
  | { type: 'stage'; stage: string; node?: string }
  | { type: 'item_result'; data: unknown }
  | { type: 'result'; data: T }
  | { type: 'error'; message: string };

async function readResponseError(res: Response): Promise<string> {
  const text = await res.text();
  if (!text) return res.statusText;
  try {
    const data = JSON.parse(text);
    const message = data?.error?.message ?? data?.message;
    if (Array.isArray(message)) return message.join('; ');
    if (typeof message === 'string') return message;
  } catch {
    // Fall through to raw response text.
  }
  return text;
}

export async function postStream<T>(
  url: string,
  body?: BodyInit | Record<string, unknown>,
  opts: { isMultipart?: boolean; onStage?: (stage: string, node?: string) => void; onEvent?: (event: StreamEvent<T>) => void } = {},
): Promise<T> {
  let payload: BodyInit | undefined;
  if (opts.isMultipart) {
    payload = body as BodyInit;
  } else {
    payload = body ? JSON.stringify(body) : undefined;
  }

  const buildHeaders = () => {
    const headers = new Headers();
    const token = tokens.get();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    headers.set('X-Device-Id', getDeviceId());
    if (!opts.isMultipart) headers.set('Content-Type', 'application/json');
    try {
      const lang = localStorage.getItem('mathema.lang');
      if (lang === 'en' || lang === 'hi') headers.set('Accept-Language', lang);
    } catch { /* ignore */ }
    return headers;
  };

  const send = () => fetch(`${API_BASE}${url}`, { method: 'POST', headers: buildHeaders(), body: payload });

  let res = await send();
  if (res.status === 401 && isImpersonating()) {
    restoreImpersonationSession();
    throw new Error(SESSION_EXPIRED_MESSAGE);
  }
  if (res.status === 401 && !isAuthEndpoint(url)) {
    const refreshToken = tokens.getRefresh();
    if (refreshToken) {
      try {
        const { data } = await axios.post(`${API_BASE}/auth/refresh`, { refreshToken }, {
          headers: {
            'X-Device-Id': getDeviceId(),
          },
        });
        tokens.set(data.data.accessToken, data.data.refreshToken);
        res = await send();
      } catch {
        tokens.clear();
        notifySessionExpired();
        throw new Error(SESSION_EXPIRED_MESSAGE);
      }
    } else {
      tokens.clear();
      notifySessionExpired();
      throw new Error(SESSION_EXPIRED_MESSAGE);
    }
  }
  if (!res.ok || !res.body) {
    if (res.status === 401) {
      tokens.clear();
      notifySessionExpired();
      throw new Error(SESSION_EXPIRED_MESSAGE);
    }
    throw new Error(await readResponseError(res));
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: T | undefined;

  const readLine = (line: string) => {
    const event = JSON.parse(line) as StreamEvent<T>;
    opts.onEvent?.(event);
    if (event.type === 'stage') opts.onStage?.(event.stage, event.node);
    if (event.type === 'error') throw new Error(event.message);
    if (event.type === 'result') result = event.data;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) readLine(trimmed);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) readLine(buffer.trim());
  if (result === undefined) throw new Error('Stream ended without a result');
  return result;
}
export function apiErrorMessage(error: unknown): string {
  if (!axios.isAxiosError(error)) {
    return error instanceof Error ? error.message : 'Request failed';
  }
  if (error.code === 'ECONNABORTED' || /timeout/i.test(error.message)) {
    return 'Server took too long to respond. Please try again in a moment.';
  }
  if (error.code === 'ERR_NETWORK' || /Failed to fetch|Network Error|ECONNREFUSED/i.test(error.message)) {
    return 'Could not reach the worksheet API. Make sure the backend is running on port 4000, then retry.';
  }
  const data = error.response?.data;
  const nested = (data as { error?: { message?: unknown }; message?: unknown } | undefined)?.error?.message
    ?? (data as { message?: unknown } | undefined)?.message;
  const candidate = typeof nested === 'string'
    ? nested
    : typeof data === 'string'
      ? data
      : error.message;
  if (/Cannot (POST|GET|PUT|PATCH|DELETE) \//i.test(candidate) || (error.response?.status === 502 && !String(nested ?? '').trim())) {
    return 'Could not reach the worksheet API. Make sure the backend is running on port 4000, then retry.';
  }
  if (typeof data === 'string' && data.trim()) return data.trim();
  const message = (data as { error?: { message?: unknown }; message?: unknown } | undefined)?.error?.message
    ?? (data as { message?: unknown } | undefined)?.message;
  if (Array.isArray(message)) return message.map(String).join(', ');
  if (typeof message === 'string' && message.trim()) return message.trim();
  return error.message;
}

export async function patch<T>(url: string, body?: any): Promise<T> {
  const r = await api.patch(url, body);
  return r.data.data as T;
}

/**
 * 인증된 사용자의 데이터 export — JSON 파일을 브라우저가 직접 다운받게 한다.
 * 백엔드는 Content-Disposition: attachment 로 응답.
 */
export async function downloadExport(): Promise<void> {
  const r = await api.get('/users/me/export', { responseType: 'blob' });
  const blob = new Blob([r.data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vedora-data-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
