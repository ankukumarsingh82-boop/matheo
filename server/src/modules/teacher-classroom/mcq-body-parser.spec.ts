import {
  isMcqBody,
  parseMcqBody,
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
  });

  it('strips mcq options from prompt using parsed stem', () => {
    const prompt =
      'If y = x then dy/dx is a) 1 \\qquad b) 0 \\qquad c) x^2 \\qquad d) 1';
    const options = [
      { key: 'A', text: '1' },
      { key: 'B', text: '0' },
      { key: 'C', text: 'x^2' },
      { key: 'D', text: '1' },
    ];
    expect(stripMcqOptionsFromPrompt(prompt, options)).toBe('If y = x then dy/dx is');
  });
});
