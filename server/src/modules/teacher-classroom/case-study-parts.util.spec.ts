import {
  CASE_STUDY_MAX_SUBPARTS,
  normalizeCaseStudyBody,
  normalizeCaseStudyLabel,
  parseCaseStudySubQuestions,
} from './case-study-parts.util';

describe('parseCaseStudySubQuestions', () => {
  it('parses KB case study sub-questions into CBSE-style parts', () => {
    const parts = parseCaseStudySubQuestions([
      { body: 'a black king', latexBody: '\\text{a black king}', questionNumber: '5(i)' },
      {
        body: 'either a black card or a king',
        latexBody: '\\text{either a black card or a king}',
        questionNumber: '5(ii)',
      },
    ]);

    expect(parts).toHaveLength(2);
    expect(parts[0]).toEqual({ body: 'a black king', questionNumber: '(i)', marks: undefined });
    expect(parts[1].questionNumber).toBe('(ii)');
    expect(parts[1].body).toBe('either a black card or a king');
  });

  it('unwraps latexBody \\text{} when body is missing', () => {
    expect(normalizeCaseStudyBody('\\text{a black king}')).toBe('a black king');
    expect(normalizeCaseStudyLabel('5(iii)', 2)).toBe('(iii)');
  });

  it('caps sub-parts for worksheet display', () => {
    const many = Array.from({ length: 18 }, (_, i) => ({
      body: `part ${i + 1}`,
      questionNumber: `5(${['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii'][i]})`,
    }));
    const parts = parseCaseStudySubQuestions(many, { maxParts: CASE_STUDY_MAX_SUBPARTS });
    expect(parts).toHaveLength(5);
    expect(parts[0].questionNumber).toBe('(i)');
    expect(parts[4].questionNumber).toBe('(v)');
  });

  it('returns empty for non-arrays', () => {
    expect(parseCaseStudySubQuestions(null)).toEqual([]);
    expect(parseCaseStudySubQuestions({ steps: ['a'] })).toEqual([]);
  });
});
