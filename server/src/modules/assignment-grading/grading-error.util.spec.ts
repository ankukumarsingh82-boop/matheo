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

  it('parses NDJSON corrector errors', () => {
    const body = '{"type":"progress","message":"starting"}\n{"type":"error","message":"Deployment not found"}';
    expect(parseCorrectorErrorBody(body)).toBe('Deployment not found');
  });
});
