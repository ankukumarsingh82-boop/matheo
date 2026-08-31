import {
  extractMathSpans,
  restoreMathSpans,
} from './hinglish-math-spans';

describe('extractMathSpans', () => {
  it('extracts inline \\( \\) and keeps units inside \\text', () => {
    const text =
      'You stopped with \\(dA/dt=32x\\) and did not substitute x=12 to get \\(83\\text{ cm}^2/\\text{s}\\).';
    expect(extractMathSpans(text)).toEqual([
      '\\(dA/dt=32x\\)',
      '\\(83\\text{ cm}^2/\\text{s}\\)',
    ]);
  });

  it('prefers $$ over $', () => {
    expect(extractMathSpans('See $$a+b$$ then $c$.')).toEqual(['$$a+b$$', '$c$']);
  });
});

describe('restoreMathSpans', () => {
  const english =
    'You stopped with \\(dA/dt=32x\\) and did not get \\(83\\text{ cm}^2/\\text{s}\\).';

  it('keeps identical delimited spans', () => {
    const hinglish =
      'Tum \\(dA/dt=32x\\) par ruk gaye aur \\(83\\text{ cm}^2/\\text{s}\\) nahi nikala.';
    expect(restoreMathSpans(english, hinglish)).toBe(hinglish);
  });

  it('re-wraps undelimited inner formulas', () => {
    const hinglish = 'Tum dA/dt=32x par ruk gaye aur 83\\text{ cm}^2/\\text{s} nahi nikala.';
    const restored = restoreMathSpans(english, hinglish);
    expect(restored).toContain('\\(dA/dt=32x\\)');
    expect(restored).toContain('\\(83\\text{ cm}^2/\\text{s}\\)');
  });

  it('fixes double-escaped JSON backslashes', () => {
    const hinglish = 'Tum \\\\(dA/dt=32x\\\\) par ruk gaye aur \\\\(83\\\\text{ cm}^2/\\\\text{s}\\\\) nahi nikala.';
    const restored = restoreMathSpans(english, hinglish);
    expect(restored).toContain('\\(dA/dt=32x\\)');
    expect(restored).not.toContain('\\\\(dA/dt=32x\\\\)');
  });

  it('returns null when a span cannot be recovered', () => {
    expect(restoreMathSpans(english, 'Tumne method use kiya.')).toBeNull();
  });
});
