import { gateKbQuestionRow, gateQuestionLatex, kbQuestionLatexFailed, validateWorksheetLatex } from './latex-render-gate';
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

  it('wraps a mixed cases stem so KaTeX can render it', () => {
    const stem =
      'If f(x)=\\begin{cases}\\dfrac{1- \\sin^3 x}{3\\cos^2 x}, & x<\\pi/2\\\\ a, & x=\\pi/2\\\\ \\dfrac{b(1-\\sin x)}{(\\pi- 2x)^2}, & x>\\pi/2\\end{cases} is continuous at $x = \\pi/2$, then value of $a$ and $b$ are-';
    const result = validateWorksheetLatex(stem);
    expect(result.status).toBe('repaired');
    expect(result.text).toContain('\\[\\begin{cases}');
    expect(result.text).toContain('\\end{cases}\\]');
    expect(result.text).not.toMatch(/\\begin\{cases\}(?!.*\\\])/);
  });

  it('still fails irreparable fragments', () => {
    expect(validateWorksheetLatex('\\frac{1}{').status).toBe('failed');
    expect(validateWorksheetLatex('\\begin{cases}a, & x<0').status).toBe('failed');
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
    expect(gated.failed).toBe(false);
  });

  it('reports the offending option key when repair fails', () => {
    const gated = gateQuestionLatex('Pick one', [
      { key: 'A', text: '1' },
      { key: 'B', text: '\\frac{1}{' },
    ]);

    expect(gated.issues).toHaveLength(1);
    expect(gated.issues[0]).toContain('option B');
    expect(gated.failed).toBe(true);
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

  it('unwraps English sentences trapped in math mode', () => {
    const gated = gateQuestionLatex(
      '\\(For two prime numbers x and y (x < y), HCF(x, y) = x and LCM(x, y) = y.\\)',
    );
    expect(gated.body).toContain('For two prime numbers');
    expect(gated.body).not.toMatch(/^\\\(/);
    expect(gated.body).toContain('HCF');
    expect(gated.body).toContain('LCM');
    expect(gated.issues).toContain('Unwrapped prose from math mode');
  });

  it('preserves the full Q38-like passage when unwrapping mixed prose and math', () => {
    const passage =
      '\\(Anurag purchased a farmhouse having a piece of land in the shape of a semicircle of diameter 70 m. An angle of 30° is marked at A. In part I, he planted saplings of Mango tree, in part II, he grew tomatoes and in part III, he grew oranges. Based on given information, answer the following questions.\\)';
    const gated = gateQuestionLatex(passage);
    expect(gated.body).toContain('Anurag purchased a farmhouse');
    expect(gated.body).toContain('70 m');
    expect(gated.body).toContain('30°');
    expect(gated.body).toContain('In part I, he planted saplings');
    expect(gated.body).toContain('Based on given information');
  });

  it('leaves genuine math spans wrapped', () => {
    const fraction = gateQuestionLatex('\\(\\frac{AD}{BD} = \\frac{AE}{EC}\\)');
    expect(fraction.body).toBe('\\(\\frac{AD}{BD} = \\frac{AE}{EC}\\)');
    expect(fraction.issues).not.toContain('Unwrapped prose from math mode');

    const trig = gateQuestionLatex('\\(\\sin^4\\theta + \\cos^4\\theta\\)');
    expect(trig.body).toBe('\\(\\sin^4\\theta + \\cos^4\\theta\\)');
    expect(trig.issues).not.toContain('Unwrapped prose from math mode');
  });

  it('does not fail a mixed cases stem after wrapping', () => {
    const stem =
      'If f(x)=\\begin{cases}\\dfrac{1- \\sin^3 x}{3\\cos^2 x}, & x<\\pi/2\\\\ a, & x=\\pi/2\\\\ \\dfrac{b(1-\\sin x)}{(\\pi- 2x)^2}, & x>\\pi/2\\end{cases} is continuous at $x = \\pi/2$, then value of $a$ and $b$ are-';
    const gated = gateQuestionLatex(stem, [
      { key: 'A', text: '1/2, 1/4' },
      { key: 'B', text: '2, 4' },
    ]);
    expect(gated.failed).toBe(false);
    expect(gated.body).toContain('\\[\\begin{cases}');
  });

  it('unwraps a physics stem wrapped entirely in math mode', () => {
    const gated = gateQuestionLatex(
      String.raw`\(A body’s velocity changes from 10\,\mathrm{m/s} to 40\,\mathrm{m/s} in 5\,\mathrm{s}. What is its average acceleration?\)`,
    );
    expect(gated.failed).toBe(false);
    expect(gated.body).toContain('average acceleration');
    expect(gated.body).not.toMatch(/^\\\(/);
    expect(gated.issues).toContain('Unwrapped prose from math mode');
  });
});

describe('kbQuestionLatexFailed', () => {
  it('fails when a case-study sub-question cannot render', () => {
    expect(kbQuestionLatexFailed({
      body: 'A pulley lifts a beam.',
      subQuestions: [{ body: '\\frac{1}{' }],
    })).toBe(true);
  });

  it('repairs prose-wrapped sub-questions without failing the row', () => {
    const gated = gateKbQuestionRow({
      body: 'Read the passage.',
      casePassage: 'A machine lifts a load.',
      subQuestions: [
        { body: String.raw`\(Name the physical quantity whose SI unit is \(\mathrm{m/s}\).\)` },
      ],
    });
    expect(gated.failed).toBe(false);
    const parts = gated.subQuestions as Array<{ body: string }>;
    expect(parts[0].body).toContain('Name the physical quantity');
  });
});
