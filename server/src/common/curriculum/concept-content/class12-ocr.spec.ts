import { normalizeOcrLatex } from './class12-ocr';

describe('normalizeOcrLatex', () => {
  it('repairs \\sum*{ → \\sum_{ (OCR subscript artifact)', () => {
    expect(normalizeOcrLatex('\\sum*{i=1}^{n} P(E_i)')).toBe('\\sum_{i=1}^{n} P(E_i)');
  });

  it('repairs \\vec{b}*1 → \\vec{b}_1 (closing-brace + star + digit)', () => {
    expect(normalizeOcrLatex('\\vec{b}*1\\times\\vec{b}*2')).toBe(
      '\\vec{b}_1\\times\\vec{b}_2',
    );
  });

  it('repairs ]*{ form after closing bracket', () => {
    expect(normalizeOcrLatex('A=[a_{ij}]*{m\\times n}')).toBe('A=[a_{ij}]_{m\\times n}');
  });

  it('leaves bare " * " (emphasis-style) untouched', () => {
    expect(normalizeOcrLatex('use * for emphasis')).toBe('use * for emphasis');
  });

  it('leaves numeric multiplication "2*3" untouched (narrowed regex)', () => {
    expect(normalizeOcrLatex('numeric product 2*3 stays multiplication')).toBe(
      'numeric product 2*3 stays multiplication',
    );
  });

  it('is a no-op on prose with no artifacts', () => {
    const prose =
      'Relations, reflexive, symmetric, transitive and equivalence relations.';
    expect(normalizeOcrLatex(prose)).toBe(prose);
  });
});
