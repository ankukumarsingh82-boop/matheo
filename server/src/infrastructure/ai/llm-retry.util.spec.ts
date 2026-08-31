import {
  azureEmptyContentError,
  isLlmCallRetriable,
  readAzureChatChoice,
  shouldRetryEmptyAzureContent,
} from './llm-retry.util';

describe('isLlmCallRetriable', () => {
  it('retries undici fetch failed and cause codes', () => {
    const fetchFailed = new TypeError('fetch failed');
    (fetchFailed as Error & { cause?: { code: string } }).cause = { code: 'ECONNRESET' };
    expect(isLlmCallRetriable(fetchFailed)).toBe(true);
    expect(isLlmCallRetriable({ message: 'fetch failed' })).toBe(true);
    expect(isLlmCallRetriable({ code: 'ETIMEDOUT' })).toBe(true);
    expect(isLlmCallRetriable({ cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } })).toBe(true);
  });

  it('retries 429/5xx and empty length budgets, but not auth or content_filter', () => {
    expect(isLlmCallRetriable({ status: 429 })).toBe(true);
    expect(isLlmCallRetriable({ status: 503 })).toBe(true);
    expect(isLlmCallRetriable({ status: 401 })).toBe(false);
    expect(isLlmCallRetriable(new Error('LLM_PROVIDER_NOT_CONFIGURED: missing key'))).toBe(false);

    const lengthEmpty = azureEmptyContentError('length', { completion_tokens: 1500 });
    expect(isLlmCallRetriable(lengthEmpty)).toBe(true);

    const alreadyRetried = azureEmptyContentError('length', { completion_tokens: 3000 }, { budgetRetried: true });
    expect(isLlmCallRetriable(alreadyRetried)).toBe(false);

    const filtered = azureEmptyContentError('content_filter', null);
    expect(isLlmCallRetriable(filtered)).toBe(false);
  });
});

describe('readAzureChatChoice', () => {
  it('reads content, finish_reason, and usage', () => {
    const parsed = readAzureChatChoice({
      choices: [{ finish_reason: 'length', message: { content: '' } }],
      usage: {
        prompt_tokens: 80,
        completion_tokens: 1500,
        completion_tokens_details: { reasoning_tokens: 1500 },
      },
    });
    expect(parsed.text).toBe('');
    expect(parsed.finishReason).toBe('length');
    expect(parsed.inputTokens).toBe(80);
    expect(parsed.outputTokens).toBe(1500);
    expect(parsed.usage?.completion_tokens_details?.reasoning_tokens).toBe(1500);
  });
});

describe('shouldRetryEmptyAzureContent', () => {
  it('retries length and reasoning-dominated usage, not content_filter', () => {
    expect(shouldRetryEmptyAzureContent('length', { completion_tokens: 1500 })).toBe(true);
    expect(
      shouldRetryEmptyAzureContent('stop', {
        completion_tokens: 1000,
        completion_tokens_details: { reasoning_tokens: 980 },
      }),
    ).toBe(true);
    expect(shouldRetryEmptyAzureContent('content_filter', null)).toBe(false);
    expect(shouldRetryEmptyAzureContent('stop', { completion_tokens: 200 })).toBe(false);
  });
});
