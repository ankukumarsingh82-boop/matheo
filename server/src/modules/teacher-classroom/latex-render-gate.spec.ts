import { gateQuestionLatex, validateWorksheetLatex } from './latex-render-gate';
import { parseMcqBody } from './mcq-body-parser';

describe('validateWorksheetLatex', () => {
  it('passes clean stems and options untouched', () => {
    const stem = validateWorksheetLatex('If \\(x < 7\\), then');
    expect(stem).toEqual({ status: 'ok', text: 'If \\(x < 7\\), then' });

    const option = validateWorksheetLatex('x \\in (-\\infty, -7) \\cup [11, \\infty)');
    expect(option.status).toBe('ok');
    expect(option.text).toBe('x \\in (-\\infty, -7) \\cup [11, \\infty)');
  });

  it('repairs a leading stray brace that KaTeX would reject', () => {
    const result = validateWorksheetLatex('} -x \\le -7');
    expect(result.status).toBe('repaired');
    expect(result.text).toBe('-x \\le -7');
  });

  it('repairs a stem left with an unclosed \\(\\text{ tail', () => {
    const result = validateWorksheetLatex('If \\(x < 7\\), then \\(\\text{');
    expect(result.status).toBe('repaired');
    expect(result.text).toBe('If \\(x < 7\\), then');
  });

  it('repairs an orphaned closing delimiter mid-fragment', () => {
    const result = validateWorksheetLatex('\\frac{p}{r} < \\frac{q}{r}\\)');
    expect(result.status).toBe('repaired');
    expect(result.text).toBe('\\frac{p}{r} < \\frac{q}{r}');
  });

  it('flags genuinely broken math that cleanup cannot save', () => {
    const result = validateWorksheetLatex('\\frac{1}{');
    expect(result.status).toBe('failed');
    expect(result.reason).toBeTruthy();
  });

  it('treats empty input as ok', () => {
    expect(validateWorksheetLatex('')).toEqual({ status: 'ok', text: '' });
    expect(validateWorksheetLatex(null)).toEqual({ status: 'ok', text: '' });
  });

  it('validates bare math the renderer will wrap', () => {
    expect(validateWorksheetLatex('-x \\le -7').status).toBe('ok');
    expect(validateWorksheetLatex('x \\in [10, \\infty)').status).toBe('ok');
  });
});

describe('gateQuestionLatex', () => {
  it('returns repaired body and options without issues when cleanup succeeds', () => {
    const gated = gateQuestionLatex('If \\(x < 7\\), then \\(\\text{', [
      { key: 'A', text: '} -x < -7' },
      { key: 'B', text: '} -x \\le -7' },
    ]);

    expect(gated.body).toBe('If \\(x < 7\\), then');
    expect(gated.options).toEqual([
      { key: 'A', text: '-x < -7' },
      { key: 'B', text: '-x \\le -7' },
    ]);
    expect(gated.issues).toEqual([]);
  });

  it('reports the offending option key when repair fails', () => {
    const gated = gateQuestionLatex('Pick one', [
      { key: 'A', text: '1' },
      { key: 'B', text: '\\frac{1}{' },
    ]);

    expect(gated.issues).toHaveLength(1);
    expect(gated.issues[0]).toContain('option B');
  });

  it('keeps every real extract question renderable end to end', () => {
    const bodies = [
      '\\(If \\(x < 7\\), then\\) \\qquad \\(\\( (a) -x < -7\\)\\) \\qquad \\(\\( (b) -x \\le -7\\)\\) \\qquad \\(\\( (c) -x > -7\\)\\) \\qquad \\(\\( (d) -x \\ge -7\\)\\)',
      '\\(If \\(|x + 2| \\le 9\\), then\\) \\qquad \\(\\( (a) x \\in (-7, 11)\\)\\) \\qquad \\(\\( (b) x \\in [-11, 7]\\)\\) \\qquad \\(\\( (c) x \\in (-\\infty, -7) \\cup (11, \\infty)\\)\\) \\qquad \\(\\( (d) x \\in (-\\infty, -7) \\cup [11, \\infty)\\)\\)',
      '\\(If \\(p > q\\) and \\(r < 0\\), then which of the following is true?\\) \\qquad \\(\\( (a) pr > qr\\)\\) \\qquad \\(\\( (b) pr \\ge qr\\)\\) \\qquad \\(\\( (c) \\frac{p}{r} > \\frac{q}{r}\\)\\) \\qquad \\(\\( (d) \\frac{p}{r} < \\frac{q}{r}\\)    [CBSE 2024]\\)',
    ];

    for (const body of bodies) {
      const parsed = parseMcqBody(body);
      expect(parsed).not.toBeNull();
      const gated = gateQuestionLatex(parsed!.stem, parsed!.options);
      expect(gated.issues).toEqual([]);
      expect(gated.body).not.toMatch(/\\text\{$/);
      for (const option of gated.options ?? []) {
        expect(option.text).not.toMatch(/^\s*\\?\}/);
      }
    }
  });

  it('does not treat markdown tables as broken LaTeX', () => {
    const body = [
      'The number of students is given below.',
      '| Class | VI-A | VI-B |',
      '| --- | --- | --- |',
      '| Absent | 3 | 7 |',
      'Which class had \\(x > 0\\)?',
    ].join('\n');
    const result = validateWorksheetLatex(body);
    expect(result.status).toBe('ok');
    expect(result.text).toContain('| Absent | 3 | 7 |');
    const gated = gateQuestionLatex(body);
    expect(gated.issues).toEqual([]);
    expect(gated.body).toContain('| Class | VI-A | VI-B |');
  });
});
