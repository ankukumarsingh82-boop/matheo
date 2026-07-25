import { extractGradingError, parseCorrectorErrorBody, sanitizeGradingErrorForStudent } from './grading-error.util';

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
});
