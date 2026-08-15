import {
  gradingProgressFromCorrectorEvent,
  initialGradingProgress,
  stageIndexFromProgress,
} from './grading-progress.util';

describe('grading-progress.util', () => {
  it('maps corrector stage events to progress nodes', () => {
    let progress = initialGradingProgress();
    progress = gradingProgressFromCorrectorEvent(
      progress,
      { type: 'stage', node: 'ocr_answer_sheet', stage: 'OCR answer sheet…' },
      7,
    );
    expect(progress.node).toBe('ocr');

    progress = gradingProgressFromCorrectorEvent(
      progress,
      { type: 'stage', node: 'mark_answers', stage: 'AI marking 7 question(s)…' },
      7,
    );
    expect(progress.node).toBe('mark');
    expect(progress.totalCount).toBe(7);
  });

  it('increments marked count on item_result events', () => {
    const progress = gradingProgressFromCorrectorEvent(
      {
        node: 'mark',
        label: 'AI marking 3 questions…',
        markedCount: 1,
        totalCount: 3,
        startedAt: new Date().toISOString(),
      },
      { type: 'item_result', data: { index: 1 } },
      3,
    );
    expect(progress.markedCount).toBe(2);
    expect(progress.label).toContain('2 of 3');
  });

  it('derives stage index from server progress', () => {
    expect(
      stageIndexFromProgress(
        { node: 'mark', label: 'AI marking', startedAt: new Date().toISOString() },
        'PROCESSING',
        7,
      ),
    ).toBe(5);
  });

  it('keeps the OCR node on heartbeat while updating the label', () => {
    const progress = gradingProgressFromCorrectorEvent(
      {
        node: 'ocr',
        label: 'Reading your answer sheet (OCR)…',
        startedAt: new Date().toISOString(),
      },
      { type: 'heartbeat', node: 'ocr_answer_sheet', stage: 'Reading your answer sheet (OCR)… 16s' },
      8,
    );
    expect(progress.node).toBe('ocr');
    expect(progress.label).toBe('Reading your answer sheet (OCR)… 16s');
  });

  it('keeps failure highlight on the stage that was running', () => {
    expect(
      stageIndexFromProgress(
        {
          node: 'split',
          label: 'Splitting your answers by question…',
          startedAt: new Date().toISOString(),
        },
        'FAILED',
        7,
      ),
    ).toBe(3);
  });
});
