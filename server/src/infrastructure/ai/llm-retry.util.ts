export const LLM_FETCH_TIMEOUT_MS = 60_000;

const NETWORK_CODES = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT',
  'ABORT_ERR',
]);

export type AzureChatUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
};

export type AzureChatChoice = {
  text: string;
  finishReason: string | null;
  usage: AzureChatUsage | null;
  inputTokens: number;
  outputTokens: number;
};

function errorCodes(err: unknown): string[] {
  const row = err as { code?: unknown; cause?: { code?: unknown } } | null;
  return [row?.code, row?.cause?.code]
    .filter((code) => typeof code === 'string' && code.trim())
    .map((code) => String(code));
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String((err as { message?: unknown })?.message ?? err ?? '');
}

export function isLlmCallRetriable(err: unknown): boolean {
  const row = err as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown };
    emptyContent?: unknown;
    finishReason?: unknown;
    budgetRetried?: unknown;
    name?: unknown;
  } | null;

  const status = row?.status ?? row?.statusCode ?? row?.response?.status;
  if (status === 429) return true;
  if (typeof status === 'number' && status >= 500 && status < 600) return true;

  if (errorCodes(err).some((code) => NETWORK_CODES.has(code))) return true;

  const message = errorMessage(err);
  if (/fetch failed/i.test(message)) return true;
  if (row?.name === 'TimeoutError' || row?.name === 'AbortError') return true;
  if (/aborted|timed out|timeout/i.test(message) && !/LLM_PROVIDER_NOT_CONFIGURED/i.test(message)) {
    return true;
  }

  if (row?.emptyContent) {
    if (row.budgetRetried) return false;
    return row.finishReason === 'length' || row.finishReason == null;
  }

  return false;
}

export function readAzureChatChoice(json: unknown): AzureChatChoice {
  const root = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  const choices = Array.isArray(root.choices) ? root.choices : [];
  const choice = (choices[0] && typeof choices[0] === 'object'
    ? (choices[0] as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const message = choice.message && typeof choice.message === 'object'
    ? (choice.message as Record<string, unknown>)
    : {};
  const raw = message.content;
  const text = typeof raw === 'string' ? raw : '';
  const finishReason = typeof choice.finish_reason === 'string' ? choice.finish_reason : null;
  const usage =
    root.usage && typeof root.usage === 'object' ? (root.usage as AzureChatUsage) : null;
  return {
    text,
    finishReason,
    usage,
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
  };
}

export function shouldRetryEmptyAzureContent(
  finishReason: string | null,
  usage: AzureChatUsage | null,
): boolean {
  if (finishReason === 'content_filter') return false;
  if (finishReason === 'length') return true;
  const reasoning = usage?.completion_tokens_details?.reasoning_tokens ?? 0;
  const completion = usage?.completion_tokens ?? 0;
  if (reasoning > 0 && completion > 0 && reasoning >= completion * 0.9) return true;
  return finishReason == null && !usage;
}

export function azureEmptyContentError(
  finishReason: string | null,
  usage: AzureChatUsage | null,
  opts?: { budgetRetried?: boolean },
): Error {
  const reasoning = usage?.completion_tokens_details?.reasoning_tokens;
  const completion = usage?.completion_tokens;
  const err = new Error(
    `Azure OpenAI returned empty content (finish_reason=${finishReason ?? 'unknown'}, completion_tokens=${completion ?? '?'}, reasoning_tokens=${reasoning ?? '?'})`,
  ) as Error & {
    emptyContent: true;
    finishReason: string | null;
    budgetRetried: boolean;
  };
  err.emptyContent = true;
  err.finishReason = finishReason;
  err.budgetRetried = Boolean(opts?.budgetRetried);
  return err;
}
