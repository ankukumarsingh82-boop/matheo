import {
  extractGradingError,
  isRetryableCorrectorTransportError,
  parseCorrectorErrorBody,
  runWithOneRetry,
  runWithRetries,
  sanitizeGradingErrorForStudent,
} from './grading-error.util';

describe('grading-error.util', () => {
  it('extracts gradingError from summary', () => {
    expect(extractGradingError({ gradingError: 'Corrector down' })).toBe('Corrector down');
    expect(extractGradingError({ verdict: 'ok' })).toBeNull();
  });

  it('sanitizes technical errors for students', () => {
    expect(sanitizeGradingErrorForStudent('No module named app')).toContain('temporarily unavailable');
    expect(sanitizeGradingErrorForStudent('Could not load submission files: blob missing')).toContain('could not read');
  });

  it('maps rate-limit / structured-output failures to a retryable student message', () => {
    expect(
      sanitizeGradingErrorForStudent(
        'Marking LLM rate limited after 5 attempts: Error code: 429 - rate_limit_exceeded',
      ),
    ).toContain('temporarily busy');
    expect(
      sanitizeGradingErrorForStudent('Failed to get structured output after 3 attempts'),
    ).toContain('temporarily busy');
  });

  it('parses NDJSON corrector errors', () => {
    const body = '{"type":"progress","message":"starting"}\n{"type":"error","message":"Deployment not found"}';
    expect(parseCorrectorErrorBody(body)).toBe('Deployment not found');
  });

  it('maps Envoy connection-termination to the unavailable student message', () => {
    const envoy =
      'upstream connect error or disconnect/reset before headers. reset reason: connection termination';
    expect(sanitizeGradingErrorForStudent(envoy)).toBe(
      'Grading service was temporarily unavailable. Please contact your teacher.',
    );
    expect(sanitizeGradingErrorForStudent('connection reset by peer')).toContain(
      'temporarily unavailable',
    );
  });

  it('treats Envoy 502/503 as retryable transport errors', () => {
    expect(
      isRetryableCorrectorTransportError(
        'upstream connect error or disconnect/reset before headers. reset reason: connection termination',
      ),
    ).toBe(true);
    expect(isRetryableCorrectorTransportError('Corrector request failed (502)')).toBe(true);
    expect(isRetryableCorrectorTransportError('Bad Gateway')).toBe(true);
    expect(isRetryableCorrectorTransportError('Answer sheet expands to 99 page(s)')).toBe(false);
  });

  it('maps Bad Gateway to the unavailable student message', () => {
    expect(sanitizeGradingErrorForStudent('Bad Gateway')).toBe(
      'Grading service was temporarily unavailable. Please contact your teacher.',
    );
  });

  it('runWithRetries with zero delays retries three times', async () => {
    let calls = 0;
    await expect(
      runWithRetries(
        async () => {
          calls += 1;
          throw new Error('Bad Gateway');
        },
        { delaysMs: [0, 0, 0] },
      ),
    ).rejects.toThrow(/Bad Gateway/);
    expect(calls).toBe(4);
  });

  it('retries a transport error once then returns', async () => {
    let calls = 0;
    const result = await runWithOneRetry(
      async () => {
        calls += 1;
        if (calls === 1) throw new Error('connection termination');
        return 'ok';
      },
      { delayMs: 0 },
    );
    expect(result).toBe('ok');
    expect(calls).toBe(2);
  });

  it('does not retry a non-transport error', async () => {
    let calls = 0;
    await expect(
      runWithOneRetry(
        async () => {
          calls += 1;
          throw new Error('Answer sheet expands to 99 page(s)');
        },
        { delayMs: 0 },
      ),
    ).rejects.toThrow(/99 page/);
    expect(calls).toBe(1);
  });
});
