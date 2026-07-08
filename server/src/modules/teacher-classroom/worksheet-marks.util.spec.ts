import { WorksheetQuestionKind } from '@prisma/client';
import { defaultMarksForQuestionKind, defaultMarksForQuestionType, resolveQuestionMarks } from './worksheet-marks.util';

describe('worksheet-marks.util', () => {
  it('defaults MCQ to 1 and other kinds to 5', () => {
    expect(defaultMarksForQuestionKind(WorksheetQuestionKind.MCQ)).toBe(1);
    expect(defaultMarksForQuestionKind(WorksheetQuestionKind.FREE_RESPONSE)).toBe(5);
  });

  it('defaults question types from upload metadata', () => {
    expect(defaultMarksForQuestionType('mcq')).toBe(1);
    expect(defaultMarksForQuestionType('short')).toBe(5);
  });

  it('preserves quick-generate marks when requested', () => {
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.MCQ,
        marks: 2,
        preserveExisting: true,
      }),
    ).toBe(2);
  });

  it('applies kind defaults when marks missing', () => {
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.MCQ,
        marks: null,
      }),
    ).toBe(1);
  });
});
