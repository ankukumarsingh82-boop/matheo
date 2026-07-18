import { mergeGradingArtifacts, parseGradingArtifacts } from './grading-artifacts';

describe('grading-artifacts', () => {
  it('parses and merges OCR then prompts without dropping OCR', () => {
    const afterOcr = mergeGradingArtifacts(null, {
      rawAnswerSheetOcr: 'raw sheet text',
      ocrCapturedAt: '2026-07-18T00:00:00.000Z',
    });
    expect(afterOcr.rawAnswerSheetOcr).toBe('raw sheet text');

    const afterMark = mergeGradingArtifacts(afterOcr, {
      markingPrompts: [{ questionNumber: '1', prompt: 'FULL PROMPT with student work' }],
      promptsCapturedAt: '2026-07-18T00:01:00.000Z',
    });
    expect(afterMark.rawAnswerSheetOcr).toBe('raw sheet text');
    expect(afterMark.markingPrompts?.[0]?.prompt).toContain('FULL PROMPT');
  });

  it('ignores malformed marking prompts', () => {
    const parsed = parseGradingArtifacts({
      markingPrompts: [{ questionNumber: 1, prompt: 'bad' }, { questionNumber: '2', prompt: 'ok' }],
    });
    expect(parsed.markingPrompts).toEqual([{ questionNumber: '2', prompt: 'ok' }]);
  });

  it('strips null bytes from OCR and prompts before persist', () => {
    const merged = mergeGradingArtifacts(null, {
      rawAnswerSheetOcr: 'hello\u0000world',
      markingPrompts: [{ questionNumber: '1', prompt: 'p\u0000rompt' }],
    });
    expect(merged.rawAnswerSheetOcr).toBe('helloworld');
    expect(merged.markingPrompts?.[0]?.prompt).toBe('prompt');
  });
});
