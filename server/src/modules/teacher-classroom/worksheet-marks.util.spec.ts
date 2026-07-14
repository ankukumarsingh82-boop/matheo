import { WorksheetQuestionKind } from '@prisma/client';
import { defaultMarksForQuestionKind, defaultMarksForQuestionType, resolveQuestionMarks } from './worksheet-marks.util';

describe('worksheet-marks.util', () => {
  it('defaults every question kind to 5 marks', () => {
    expect(defaultMarksForQuestionKind(WorksheetQuestionKind.MCQ)).toBe(5);
    expect(defaultMarksForQuestionKind(WorksheetQuestionKind.FREE_RESPONSE)).toBe(5);
  });

  it('defaults every question type to 5 marks', () => {
    expect(defaultMarksForQuestionType('mcq')).toBe(5);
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

  it('ignores stored marks for upload/build and applies 5-mark defaults', () => {
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.MCQ,
        marks: 1,
        preserveExisting: false,
      }),
    ).toBe(5);
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.FREE_RESPONSE,
        marks: 2,
        questionType: 'short',
      }),
    ).toBe(5);
  });

  it('applies kind defaults when marks missing', () => {
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.MCQ,
        marks: null,
      }),
    ).toBe(5);
  });
});
