import {
  CORRECT_PRINT_TOKEN,
  isCorrectPrintInstruction,
  resolveAiEditInstruction,
} from './worksheet-ai-edit.service';

describe('Correct Print instruction', () => {
  it('accepts the short client token', () => {
    expect(CORRECT_PRINT_TOKEN.length).toBeLessThan(500);
    expect(isCorrectPrintInstruction(CORRECT_PRINT_TOKEN)).toBe(true);
    expect(isCorrectPrintInstruction('correct-print')).toBe(true);
  });

  it('expands the token to the print/table rubric', () => {
    const resolved = resolveAiEditInstruction('correct-print');
    expect(resolved).toMatch(/GitHub-flavored markdown table/);
    expect(resolved).toMatch(/Pictograph/);
    expect(resolved.length).toBeGreaterThan(500);
  });

  it('still recognizes the legacy long instruction', () => {
    expect(
      isCorrectPrintInstruction('Fix this worksheet question for print and KaTeX rendering.'),
    ).toBe(true);
  });

  it('leaves ordinary teacher instructions unchanged', () => {
    expect(isCorrectPrintInstruction('Make option B clearer')).toBe(false);
    expect(resolveAiEditInstruction('Make option B clearer')).toBe('Make option B clearer');
  });
});
