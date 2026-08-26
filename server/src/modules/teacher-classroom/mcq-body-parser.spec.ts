import {
  ASSERTION_REASON_OPTIONS,
  applyAssertionReasonOptions,
  extractMcqOptionsByLabelBoundaries,
  isAssertionReasonBody,
  isInternalChoiceBody,
  isMcqBody,
  parseMcqBody,
  sanitizeMcqFragment,
  stripAssertionReasonChoiceLines,
  stripLeadingQuestionNumber,
  stripMcqOptionsFromPrompt,
} from './mcq-body-parser';

describe('mcq-body-parser', () => {
  it('parses lowercase qquad-separated options with stem', () => {
    const body =
      '1. If x = a cos³ t, y = a sin³ t then dy/dx at t = 3π/4 is a) -1 \\qquad b) -1/\\sqrt{3} \\qquad c) -\\sqrt{3} \\qquad d) 1';
    const parsed = parseMcqBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.stem).toContain('dy/dx');
    expect(parsed!.options).toEqual([
      { key: 'A', text: '-1' },
      { key: 'B', text: '-1/\\sqrt{3}' },
      { key: 'C', text: '-\\sqrt{3}' },
      { key: 'D', text: '1' },
    ]);
  });

  it('parses paren qquad options from corrector golden snippet', () => {
    const body = '(a) 1 \\qquad (b) 0 \\qquad (c) x^2 \\qquad (d) 1';
    const parsed = parseMcqBody(body);
    expect(parsed).toEqual({
      stem: '',
      options: [
        { key: 'A', text: '1' },
        { key: 'B', text: '0' },
        { key: 'C', text: 'x^2' },
        { key: 'D', text: '1' },
      ],
    });
  });

  it('parses text-label qquad options with stray braces', () => {
    const body = String.raw`\(\text{a} } -1 \qquad \text{b} } 0\)`;
    const parsed = parseMcqBody(body);
    expect(parsed).toEqual({
      stem: '',
      options: [
        { key: 'A', text: '-1' },
        { key: 'B', text: '0' },
      ],
    });
  });

  it('parses uppercase options without qquad', () => {
    const body = 'Pick one (A) first \\qquad (B) second';
    const parsed = parseMcqBody(body);
    expect(parsed?.options).toEqual([
      { key: 'A', text: 'first' },
      { key: 'B', text: 'second' },
    ]);
    expect(parsed?.stem).toBe('Pick one');
  });

  it('returns null for non-mcq text', () => {
    expect(parseMcqBody('Find the derivative of sin x')).toBeNull();
    expect(isMcqBody('Find the derivative of sin x')).toBe(false);
  });

  it('strips duplicate leading question numbers', () => {
    expect(stripLeadingQuestionNumber('1. If x = 2', '1')).toBe('If x = 2');
    expect(stripLeadingQuestionNumber('2) Evaluate', '2')).toBe('Evaluate');
    expect(stripLeadingQuestionNumber('1. 1. If x < 7', '1')).toBe('If x < 7');
    expect(stripLeadingQuestionNumber('6. 6.If |x-1|', '6')).toBe('If |x-1|');
    expect(stripLeadingQuestionNumber('14.The shaded part', '14')).toBe('The shaded part');
    expect(stripLeadingQuestionNumber('14. 14.The shaded part', '14')).toBe('The shaded part');
    expect(stripLeadingQuestionNumber('26. 26. (a) Prove that: …', '26')).toMatch(
      /^\(a\) Prove/,
    );
    expect(stripLeadingQuestionNumber('26. 26. (a) Prove that: …', undefined)).toMatch(
      /^\(a\) Prove/,
    );
    expect(stripLeadingQuestionNumber('2025 is the year. Find x.', '1')).toBe(
      '2025 is the year. Find x.',
    );
  });

  it('sanitizes FIG tokens and Fig captions from option fragments', () => {
    expect(
      sanitizeMcqFragment('x \\in (5, \\infty)\\) [FIG_3] \\text{Fig. 6.5}'),
    ).toBe('x \\in (5, \\infty)');
    expect(sanitizeMcqFragment('6 cm [FIG_?]')).toBe('6 cm');
    expect(sanitizeMcqFragment('as shown [FIG7] below')).toBe('as shown below');
  });

  it('parses stem-only first chunk with double-wrapped option parts (Abhishekh)', () => {
    const body =
      '\\(If \\(x < 7\\), then\\) \\qquad \\(\\( (a) -x < -7\\)\\) \\qquad \\(\\( (b) -x \\le -7\\)\\) \\qquad \\(\\( (c) -x > -7\\)\\) \\qquad \\(\\( (d) -x \\ge -7\\)\\)';
    const parsed = parseMcqBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.stem).toMatch(/If/);
    expect(parsed!.stem).not.toMatch(/\\qquad/);
    expect(parsed!.options).toEqual([
      { key: 'A', text: '-x < -7' },
      { key: 'B', text: '-x \\le -7' },
      { key: 'C', text: '-x > -7' },
      { key: 'D', text: '-x \\ge -7' },
    ]);
  });

  it('peels stem + trailing \\(A) ... \\) without leaking delimiters into option A', () => {
    const body =
      'If $x < 7$, then \\(A) \\ -x < -7\\) \\qquad \\(B) -x \\le -7\\) \\qquad \\(C) -x > -7\\) \\qquad \\(D) -x \\ge -7\\)';
    const parsed = parseMcqBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.stem).toBe('If $x < 7$, then');
    expect(parsed!.stem).not.toMatch(/\\/);
    expect(parsed!.options).toEqual([
      { key: 'A', text: '-x < -7' },
      { key: 'B', text: '-x \\le -7' },
      { key: 'C', text: '-x > -7' },
      { key: 'D', text: '-x \\ge -7' },
    ]);
  });

  it('does not steal D closer from corrector per-chunk \\(wrap\\) lines', () => {
    const body =
      '\\(If $x < 7$, then (A) -x < -7\\) \\qquad \\((B) -x \\le -7\\) \\qquad \\((C) -x > -7\\) \\qquad \\((D) -x \\ge -7\\)';
    const parsed = parseMcqBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.stem).toContain('If $x < 7$');
    expect(parsed!.options).toEqual([
      { key: 'A', text: '-x < -7' },
      { key: 'B', text: '-x \\le -7' },
      { key: 'C', text: '-x > -7' },
      { key: 'D', text: '-x \\ge -7' },
    ]);
    for (const option of parsed!.options) {
      expect(option.text).not.toMatch(/\\[()]/);
    }
  });

  it('keeps nested interval parentheses in option text', () => {
    const body =
      'Then (a) x \\in (10, \\infty) \\qquad (b) x \\in [10, \\infty) \\qquad (c) x \\in (-\\infty, 10] \\qquad (d) x \\in [-10, 10)';
    const parsed = parseMcqBody(body);
    expect(parsed?.options[0]).toEqual({ key: 'A', text: 'x \\in (10, \\infty)' });
    expect(parsed?.options[2]).toEqual({ key: 'C', text: 'x \\in (-\\infty, 10]' });
  });

  it('assigns A–D for unlabeled \\qquad option math (Abhishekh try 7)', () => {
    const body =
      'If \\(x < 7\\), then \\( -x < -7 \\) \\qquad \\( -x \\le -7 \\) \\qquad \\( -x > -7 \\) \\qquad \\( -x \\ge -7 \\)';
    const parsed = parseMcqBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.stem).toBe('If \\(x < 7\\), then');
    expect(parsed!.options).toEqual([
      { key: 'A', text: '-x < -7' },
      { key: 'B', text: '-x \\le -7' },
      { key: 'C', text: '-x > -7' },
      { key: 'D', text: '-x \\ge -7' },
    ]);
  });

  it('does not treat algebra (x-a)/(y-b) prove stems as MCQ (Q6 regression)', () => {
    const body =
      'If \\((x-a)^{2}+(y-b)^{2}=c^{2}\\) then prove that \\(\\displaystyle\\frac{[1+(dy/dx)^{2}]^{3/2}}{d^{2}y/dx^{2}}\\) is constant & independent of a & b';
    expect(parseMcqBody(body)).toBeNull();
    expect(extractMcqOptionsByLabelBoundaries(body)).toEqual([]);
    expect(isMcqBody(body)).toBe(false);
  });

  it('parses unlabeled interval MCQ without treating , a) as labels (Q5 regression)', () => {
    const body =
      'If x and a are real numbers such that a > 0 and |x| > a, then \\qquad x \\in (-\\infty, a) \\qquad x \\in [-\\infty, a) \\qquad x \\in (-a, a) \\qquad x \\in (-\\infty, -a) \\cup (a, \\infty)';
    const parsed = parseMcqBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.stem).toMatch(/then/i);
    expect(parsed!.options).toHaveLength(4);
    expect(parsed!.options.map((option) => option.key)).toEqual(['A', 'B', 'C', 'D']);
    expect(parsed!.options[0].text).toContain('\\in');
    expect(extractMcqOptionsByLabelBoundaries(body)).toEqual([]);
  });

  it('still extracts newline bare A)/B) choice labels', () => {
    const body = 'Choose:\nA) first\nB) second\nC) third\nD) fourth';
    expect(extractMcqOptionsByLabelBoundaries(body)).toEqual([
      { key: 'A', text: 'first' },
      { key: 'B', text: 'second' },
      { key: 'C', text: 'third' },
      { key: 'D', text: 'fourth' },
    ]);
  });

  it('hardcodes A–D for classic Assertion (A) + Reason (R)', () => {
    const body =
      'Assertion (A): For any positive real number x, x + 1/x ≥ 2.\nReason (R): AM ≥ GM.\n(a) Both Assertion (A) and Reason (R) are true, and Reason (R) is the correct explanation of Assertion (A).\n(b) Both Assertion (A) and Reason (R) are true, but Reason (R) is NOT the correct explanation of Assertion (A).';
    const parsed = parseMcqBody(body);
    expect(isAssertionReasonBody(body)).toBe(true);
    expect(parsed?.options).toEqual(ASSERTION_REASON_OPTIONS);
    expect(parsed!.stem).toContain('Assertion (A)');
    expect(parsed!.stem).toContain('Reason (R)');
    expect(parsed!.stem).not.toMatch(/Both Assertion/);
  });

  it('detects Statement-1 (A) / Statement-2 (R) and hardcodes options', () => {
    const body =
      'Statement-1 (A): If a, b are positive real numbers, then a/b + b/a ≥ 2.\nStatement-2 (R): The sum of a positive real number and its reciprocal is always ≥ 2.';
    const parsed = applyAssertionReasonOptions(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.options).toHaveLength(4);
    expect(parsed!.options).toEqual(ASSERTION_REASON_OPTIONS);
    expect(parsed!.stem).toMatch(/Statement-1 \(A\)/i);
    expect(parsed!.stem).toMatch(/Statement-2 \(R\)/i);
  });

  it('detects swapped Statement-1 (R) / Statement-2 (A)', () => {
    const body =
      'Statement-1 (R): AM ≥ GM.\nStatement-2 (A): For any positive real x, x + 1/x ≥ 2.';
    expect(isAssertionReasonBody(body)).toBe(true);
    expect(parseMcqBody(body)?.options).toEqual(ASSERTION_REASON_OPTIONS);
  });

  it('strips ASSERTION-REASON rubric preamble and keeps statements only', () => {
    const body =
      'ASSERTION-REASON BASED MCQs \\qquad (a) Statement – 1 is true, Statement – 2 is true; Statement – 2 is a correct explanation for Statement – 1. \\qquad (b) Statement – 1 is true, Statement – 2 is true; Statement – 2 is not a correct explanation for Statement – 1. \\qquad 21. Statement-1 (A): For any positive real number x, x + 1/x ≥ 2. Statement-2 (R): AM ≥ GM.';
    const parsed = parseMcqBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.options).toEqual(ASSERTION_REASON_OPTIONS);
    expect(parsed!.stem).toMatch(/Statement-1 \(A\)/i);
    expect(parsed!.stem).toMatch(/Statement-2 \(R\)/i);
    expect(parsed!.stem).not.toMatch(/ASSERTION-REASON BASED/i);
    expect(parsed!.stem).not.toMatch(/correct explanation for Statement/i);
  });

  it('does not treat ordinary MCQ as assertion-reason', () => {
    const body = 'Pick one (a) 1 \\qquad (b) 0 \\qquad (c) x^2 \\qquad (d) 1';
    expect(isAssertionReasonBody(body)).toBe(false);
    expect(parseMcqBody(body)?.options?.[0]).toEqual({ key: 'A', text: '1' });
  });

  it('keeps LCM (a, b, c) inside the stem when parsing paren options', () => {
    const body =
      'If a = 2^2×3, b = 2×3×5, c = 2^2×3×7 and LCM (a, b, c) = 3780, then x is equal to (A) 1 (B) 2 (C) 3 (D) 0';
    const parsed = parseMcqBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.stem).toContain('LCM (a, b, c) = 3780');
    expect(parsed!.stem).toContain('then x is equal to');
    expect(parsed!.stem).not.toMatch(/\(A\)|\(B\)|\(C\)|\(D\)/);
    expect(parsed!.options).toEqual([
      { key: 'A', text: '1' },
      { key: 'B', text: '2' },
      { key: 'C', text: '3' },
      { key: 'D', text: '0' },
    ]);
  });

  it('stripMcqOptionsFromPrompt preserves LCM (a, b, c) in the stem', () => {
    const body =
      'If a = 2^2×3, b = 2×3×5, c = 2^2×3×7 and LCM (a, b, c) = 3780, then x is equal to (A) 1 (B) 2 (C) 3 (D) 0';
    const options = [
      { key: 'A', text: '1' },
      { key: 'B', text: '2' },
      { key: 'C', text: '3' },
      { key: 'D', text: '0' },
    ];
    const stem = stripMcqOptionsFromPrompt(body, options);
    expect(stem).toContain('LCM (a, b, c) = 3780');
    expect(stem).toContain('then x is equal to');
    expect(stem).not.toMatch(/\(A\)|\(B\)|\(C\)|\(D\)/);
  });

  it('stripMcqOptionsFromPrompt strips leaked A.\\ 4 after a pictograph stem', () => {
    const body = [
      'In a pictograph, one star stands for 5 books.',
      'How many books does this show?',
      String.raw`A.\ 4`,
    ].join('\n');
    const stem = stripMcqOptionsFromPrompt(body, [
      { key: 'A', text: '4' },
      { key: 'B', text: '15' },
      { key: 'C', text: '20' },
      { key: 'D', text: '25' },
    ]);
    expect(stem).toContain('How many books does this show?');
    expect(stem).not.toMatch(/A\.\s*\\?\s*4/);
  });

  it('stripMcqOptionsFromPrompt does not wipe when fewer than 2 anchored labels exist', () => {
    const body = 'Prove that LCM (a, b, c) divides abc when a, b, c are positive integers.';
    const stem = stripMcqOptionsFromPrompt(body, []);
    expect(stem).toContain('LCM (a, b, c)');
    expect(stem).toContain('positive integers');
  });

  it('rejects internal-choice (A)/OR/(B) bodies as MCQ', () => {
    const body =
      '(A) The A.P 8, 10, 12,....... has 60 terms. Find the sum of last 10 terms.\nOR\n(B) Find the middle term of A.P 6, 13, 20, ......., 230';
    expect(isInternalChoiceBody(body)).toBe(true);
    expect(parseMcqBody(body)).toBeNull();
    expect(stripMcqOptionsFromPrompt(body, [])).toContain('OR');
    expect(stripMcqOptionsFromPrompt(body, [])).toContain('(A)');
  });

  it('still parses genuine 4-option MCQs', () => {
    const body =
      'If a = 2^2×3, b = 2×3×5, c = 2^2×3×7 and LCM (a, b, c) = 3780, then x is equal to (A) 1 (B) 2 (C) 3 (D) 0';
    expect(isInternalChoiceBody(body)).toBe(false);
    expect(parseMcqBody(body)?.options).toHaveLength(4);
  });

  it('does not treat lettered a)–d) sub-questions as MCQ options (Q11 tally)', () => {
    const body = [
      'A teacher asked 20 students how they come to school. The data is:',
      'Bus – 8, Bicycle – 5, Walking – 4, Car – 3',
      'a) Complete the tally table below:',
      'Mode of Transport Tally Marks Number of Students',
      'b) Which mode is used by the greatest number of students?',
      'c) Which mode is used by the least number of students?',
      'd) Suggest one suitable scale for a bar graph of this data (example: 1 unit = ______ students).',
    ].join('\n');
    expect(parseMcqBody(body)).toBeNull();
    expect(extractMcqOptionsByLabelBoundaries(body)).toEqual([]);
    expect(isMcqBody(body)).toBe(false);
    expect(stripMcqOptionsFromPrompt(body, [])).toContain('Complete the tally table');
    expect(stripMcqOptionsFromPrompt(body, [])).toContain('greatest number of students?');
  });

  it('does not treat Q10 a)–c) data sub-questions as MCQ options', () => {
    const body = [
      'The number of books borrowed from a library on five days is:',
      'Day Monday Tuesday Wednesday Thursday Friday',
      'Books 6 10 4 8 12',
      'a) On which day were the most books borrowed?',
      'b) On which day were the least books borrowed?',
      'c) How many books were borrowed on Monday and Thursday together?',
    ].join('\n');
    expect(parseMcqBody(body)).toBeNull();
    expect(extractMcqOptionsByLabelBoundaries(body)).toEqual([]);
    expect(stripMcqOptionsFromPrompt(body, [])).toContain('most books borrowed?');
  });

  it('does not treat lettered Make/Find/Find-difference tasks as MCQ options (Q10 digits)', () => {
    const body = [
      'Use the digits 3, 5, 7, 9 only once.',
      '(a) Make the largest number',
      '(b) Make the smallest number',
      '(c) Find the difference of the two numbers',
    ].join('\n');
    expect(parseMcqBody(body)).toBeNull();
    expect(isMcqBody(body)).toBe(false);
    expect(extractMcqOptionsByLabelBoundaries(body)).toEqual([]);
    expect(stripMcqOptionsFromPrompt(body, [])).toContain('(a) Make the largest number');
    expect(stripMcqOptionsFromPrompt(body, [])).toContain('(c) Find the difference of the two numbers');
  });

  it('splits two-column qquad so B and C are not one option', () => {
    const body = [
      'The pair of equations has (A) unique solution \\qquad (B) infinitely many solutions',
      '(C) no solution \\qquad (D) two solutions',
    ].join('\n');
    const parsed = parseMcqBody(body);
    expect(parsed).not.toBeNull();
    expect(parsed!.options.map((option) => option.key)).toEqual(['A', 'B', 'C', 'D']);
    expect(parsed!.options.find((option) => option.key === 'B')?.text).toBe(
      'infinitely many solutions',
    );
    expect(parsed!.options.find((option) => option.key === 'C')?.text).toBe('no solution');
    expect(parsed!.options.find((option) => option.key === 'B')?.text).not.toMatch(/\(C\)/);
  });

  it('peels (B) then (C) then (D) from one qquad tail', () => {
    const body = [
      '(A) first \\qquad (B) second',
      '(C) third',
      '(D) fourth',
    ].join('\n');
    const parsed = parseMcqBody(body);
    expect(parsed!.options).toEqual([
      { key: 'A', text: 'first' },
      { key: 'B', text: 'second' },
      { key: 'C', text: 'third' },
      { key: 'D', text: 'fourth' },
    ]);
  });

  it('does not split triangle ABC, LCM (a, b, c), intervals, or mid-line (C)', () => {
    const abc =
      'The figure is triangle ABC Pick (A) acute \\qquad (B) obtuse \\qquad (C) right \\qquad (D) isosceles';
    expect(parseMcqBody(abc)?.options).toHaveLength(4);
    expect(parseMcqBody(abc)!.stem).toContain('triangle ABC');

    const lcm =
      'If LCM (a, b, c) = 3780, then x is (A) 1 \\qquad (B) 2 \\qquad (C) 3 \\qquad (D) 0';
    expect(parseMcqBody(lcm)?.options).toEqual([
      { key: 'A', text: '1' },
      { key: 'B', text: '2' },
      { key: 'C', text: '3' },
      { key: 'D', text: '0' },
    ]);

    const interval =
      'Then (A) x \\in (-\\infty, a) \\qquad (B) x \\in [-a, a] \\qquad (C) x \\in (a, \\infty) \\qquad (D) none';
    expect(parseMcqBody(interval)?.options).toHaveLength(4);
    expect(parseMcqBody(interval)!.options[0].text).toContain('(-\\infty, a)');

    const midLine =
      'The system has \\qquad (A) a unique solution (C) is not used here \\qquad (B) no solution \\qquad (C) infinitely many \\qquad (D) two solutions';
    const parsed = parseMcqBody(midLine);
    expect(parsed).not.toBeNull();
    expect(parsed!.options.find((option) => option.key === 'A')?.text).toContain(
      'unique solution (C) is not used here',
    );
    expect(parsed!.options.map((option) => option.key)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('detects collapsed lowercase (a)/OR/(b) as internal choice, not MCQ', () => {
    const body =
      '(a) Solve the following pair of equations algebraically : 101x + 102y = 304 102x + 101y = 305 OR (b) In a pair of supplementary angles, the greater angle exceeds the smaller by 50°. Express the given situation as a system of linear equations in two variables and hence obtain the measure of each angle.';
    expect(isInternalChoiceBody(body)).toBe(true);
    expect(parseMcqBody(body)).toBeNull();
  });

  it('strips inline Choose: (A) Both A and R rubric from assertion-reason stems', () => {
    const input =
      'Assertion (A): For two prime numbers x and y (x < y), HCF(x, y) = x and LCM(x, y) = y. Reason (R): HCF(x, y) ≤ LCM(x, y), where x, y are any two natural numbers. Choose: (A) Both A and R true and R is correct explanation of A. (B) Both A and R true but R is not correct explanation of A. (C) A true, R false. (D) A false, R true.';
    const stem = stripAssertionReasonChoiceLines(input);
    expect(stem).toContain('Assertion (A):');
    expect(stem).toContain('Reason (R):');
    expect(stem).not.toMatch(/Choose/i);
    expect(stem).not.toContain('Both A and R');
    expect(stem).not.toContain('(C) A true');
    const parsed = applyAssertionReasonOptions(input);
    expect(parsed).not.toBeNull();
    expect(parsed!.options).toHaveLength(4);
    expect(parsed!.stem).toContain('Assertion (A):');
    expect(parsed!.stem).toContain('Reason (R):');
  });
});
