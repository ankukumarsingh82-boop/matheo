import { mergeGradingArtifacts, parseGradingArtifacts } from './grading-artifacts';

describe('grading-artifacts', () => {
  it('parses and merges OCR then prompts without dropping OCR', () => {
    const afterOcr = mergeGradingArtifacts(null, {
      rawAnswerSheetOcr: 'raw sheet text',
      ocrRawText: 'raw text field',
      ocrLatex: 'raw latex field',
      ocrStems: [{ questionNumber: '6', question: 'Draw a line PQ' }],
      ocrCapturedAt: '2026-07-18T00:00:00.000Z',
    });
    expect(afterOcr.rawAnswerSheetOcr).toBe('raw sheet text');
    expect(afterOcr.ocrRawText).toBe('raw text field');
    expect(afterOcr.ocrLatex).toBe('raw latex field');
    expect(afterOcr.ocrStems).toEqual([{ questionNumber: '6', question: 'Draw a line PQ' }]);

    const afterMark = mergeGradingArtifacts(afterOcr, {
      markingPrompts: [{ questionNumber: '1', prompt: 'FULL PROMPT with student work' }],
      promptsCapturedAt: '2026-07-18T00:01:00.000Z',
    });
    expect(afterMark.rawAnswerSheetOcr).toBe('raw sheet text');
    expect(afterMark.markingPrompts?.[0]?.prompt).toContain('FULL PROMPT');
  });

  it('merges extract and mapping pipeline stages without dropping earlier fields', () => {
    const afterOcr = mergeGradingArtifacts(null, {
      rawAnswerSheetOcr: 'raw',
      ocrCapturedAt: 't0',
    });
    const afterExtract = mergeGradingArtifacts(afterOcr, {
      cleanedAnswerSheetOcr: 'cleaned',
      cleanedOcrCapturedAt: 't1',
      slices: { '1': 'work for q1' },
      sliceHints: 'Q1: work…',
      slicerCapturedAt: 't1',
      extractedAnswers: [{
        questionNumber: '1',
        studentWork: 'x=3',
        studentAnswer: '3',
        hasStudentWork: true,
        confidence: 0.9,
      }],
      extractionTelemetry: { extractionPath: 'llm', sliceCoverage: 1, groundingFailures: 0 },
      extractCapturedAt: 't1',
    });
    const afterMapping = mergeGradingArtifacts(afterExtract, {
      questionMapping: [{
        questionNumber: '1',
        matchedBy: 'number',
        hasStudentWork: true,
        noAttempt: false,
        studentWork: 'x=3',
        ocrSliceText: 'work for q1',
      }],
      mappingCapturedAt: 't2',
    });

    expect(afterMapping.rawAnswerSheetOcr).toBe('raw');
    expect(afterMapping.cleanedAnswerSheetOcr).toBe('cleaned');
    expect(afterMapping.slices).toEqual({ '1': 'work for q1' });
    expect(afterMapping.sliceHints).toBe('Q1: work…');
    expect(afterMapping.extractedAnswers?.[0]?.studentAnswer).toBe('3');
    expect(afterMapping.extractionTelemetry?.extractionPath).toBe('llm');
    expect(afterMapping.questionMapping?.[0]?.matchedBy).toBe('number');
  });

  it('ignores malformed marking prompts', () => {
    const parsed = parseGradingArtifacts({
      markingPrompts: [{ questionNumber: 1, prompt: 'bad' }, { questionNumber: '2', prompt: 'ok' }],
    });
    expect(parsed.markingPrompts).toEqual([{ questionNumber: '2', prompt: 'ok' }]);
  });

  it('ignores malformed extract/mapping entries', () => {
    const parsed = parseGradingArtifacts({
      extractedAnswers: [{ questionNumber: 1 }, { questionNumber: '2', studentWork: 'ok' }],
      questionMapping: [{ matchedBy: 'number' }, { questionNumber: '3', matchedBy: 'slice', hasStudentWork: true }],
      slices: { '1': 'a', bad: 12 },
    });
    expect(parsed.extractedAnswers).toEqual([{ questionNumber: '2', studentWork: 'ok' }]);
    expect(parsed.questionMapping).toEqual([{
      questionNumber: '3',
      matchedBy: 'slice',
      hasStudentWork: true,
      noAttempt: false,
    }]);
    expect(parsed.slices).toEqual({ '1': 'a' });
  });

  it('strips null bytes from OCR and prompts before persist', () => {
    const merged = mergeGradingArtifacts(null, {
      rawAnswerSheetOcr: 'hello\u0000world',
      cleanedAnswerSheetOcr: 'clean\u0000ed',
      markingPrompts: [{ questionNumber: '1', prompt: 'p\u0000rompt' }],
    });
    expect(merged.rawAnswerSheetOcr).toBe('helloworld');
    expect(merged.cleanedAnswerSheetOcr).toBe('cleaned');
    expect(merged.markingPrompts?.[0]?.prompt).toBe('prompt');
  });
});
