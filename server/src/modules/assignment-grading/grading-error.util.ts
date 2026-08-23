export function extractGradingError(summary: unknown): string | null {
  if (!summary || typeof summary !== 'object') return null;
  const value = (summary as { gradingError?: unknown }).gradingError;
  if (value == null) return null;
  const message = String(value).trim();
  return message || null;
}

export function sanitizeGradingErrorForStudent(message: string | null | undefined): string | null {
  if (!message?.trim()) return null;

  let cleaned = message.trim();

  if (cleaned.includes('\n')) {
    cleaned = cleaned.split('\n').find((line) => line.trim())?.trim() ?? cleaned;
  }

  cleaned = cleaned
    .replace(/^Error:\s*/i, '')
    .replace(/^Corrector mark-candidates failed:\s*/i, '')
    .replace(/^Could not load submission files:\s*/i, 'We could not read your uploaded files. ')
    .replace(/\{[\s\S]*\}/g, '')
    .replace(/\[[\s\S]*\]/g, '')
    .trim();

  if (!cleaned) return 'Grading could not be completed. Please contact your teacher.';

  const lower = cleaned.toLowerCase();
  if (lower.includes('no module named') || lower.includes('econnrefused') || lower.includes('fetch failed')) {
    return 'Grading service was temporarily unavailable. Please contact your teacher.';
  }
  if (
    lower.includes('upstream connect')
    || lower.includes('connection termination')
    || lower.includes('connection reset')
    || lower.includes('econnreset')
    || lower.includes('bad gateway')
  ) {
    return 'Grading service was temporarily unavailable. Please contact your teacher.';
  }
  if (
    lower.includes('could not load')
    || lower.includes('not found')
    || lower.includes('blob')
    || lower.includes('could not rasterize')
  ) {
    return 'We could not read your uploaded files. Please contact your teacher or try submitting again.';
  }
  if (
    lower.includes('rate limit')
    || lower.includes('rate_limit')
    || lower.includes('too many requests')
    || lower.includes('marking llm rate limited')
    || lower.includes('failed to get structured output')
  ) {
    return 'The grading AI is temporarily busy. Please wait a minute and ask your teacher to retry grading, or try submitting again.';
  }

  if (lower.includes('deployment') && lower.includes('not found')) {
    return 'Grading AI is not configured correctly. Please contact your teacher.';
  }
  if (
    lower.includes('operation was aborted')
    || lower.includes('aborted')
    || lower.includes('timed out')
    || lower.includes('timeout')
    || lower.includes('504')
  ) {
    return 'Grading took too long and was interrupted. Your work is saved — please wait a minute and reopen this assignment, or ask your teacher to retry grading.';
  }

  return cleaned.length > 180 ? `${cleaned.slice(0, 177)}…` : cleaned;
}

export function parseCorrectorErrorBody(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return 'Corrector request failed';

  const lines = trimmed.split('\n').filter(Boolean);
  for (const line of lines.reverse()) {
    try {
      const event = JSON.parse(line) as { type?: string; message?: string; detail?: string };
      if (event.type === 'error') {
        return event.message ?? event.detail ?? trimmed;
      }
    } catch {
      // not NDJSON — fall through
    }
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as { message?: string; detail?: string; error?: string };
      return parsed.message ?? parsed.detail ?? parsed.error ?? trimmed;
    } catch {
      return trimmed;
    }
  }

  return trimmed;
}

const RETRYABLE_TRANSPORT = [
  'upstream connect',
  'connection termination',
  'connection reset',
  'econnreset',
  'socket hang up',
  'bad gateway',
];

export function isRetryableCorrectorTransportError(message: string | null | undefined): boolean {
  const lower = (message ?? '').toLowerCase();
  if (!lower) return false;
  if (RETRYABLE_TRANSPORT.some((token) => lower.includes(token))) return true;
  return /\b502\b/.test(lower) || /\b503\b/.test(lower);
}

export async function runWithRetries<T>(
  fn: () => Promise<T>,
  options?: {
    delaysMs?: number[];
    isRetryable?: (message: string) => boolean;
  },
): Promise<T> {
  const delaysMs = options?.delaysMs ?? [];
  const isRetryable = options?.isRetryable ?? isRetryableCorrectorTransportError;
  let lastError: unknown;
  const attempts = delaysMs.length + 1;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const hasRetryLeft = i < delaysMs.length;
      if (!hasRetryLeft || !isRetryable(message)) throw error;
      const delayMs = delaysMs[i] ?? 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
}

export async function runWithOneRetry<T>(
  fn: () => Promise<T>,
  options?: {
    delayMs?: number;
    isRetryable?: (message: string) => boolean;
  },
): Promise<T> {
  return runWithRetries(fn, {
    delaysMs: [options?.delayMs ?? 2_000],
    isRetryable: options?.isRetryable,
  });
}
