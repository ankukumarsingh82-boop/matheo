import { WorksheetQuestionKind, type WorksheetQuestion } from '@prisma/client';
import { defaultMarksForQuestionKind, defaultMarksForQuestionType, resolveQuestionMarks } from './worksheet-marks.util';
import { suggestedMarksForPublish } from './worksheet-publish.util';

describe('worksheet-marks.util', () => {
  it('defaults every question kind to 5 marks', () => {
    expect(defaultMarksForQuestionKind(WorksheetQuestionKind.MCQ)).toBe(5);
    expect(defaultMarksForQuestionKind(WorksheetQuestionKind.FREE_RESPONSE)).toBe(5);
  });

  it('defaults every question type to 5 marks', () => {
    expect(defaultMarksForQuestionType('mcq')).toBe(5);
    expect(defaultMarksForQuestionType('short')).toBe(5);
  });

  it('prefers stored marks when present', () => {
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.MCQ,
        marks: 2,
      }),
    ).toBe(2);
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.FREE_RESPONSE,
        marks: 3,
        questionType: 'short',
      }),
    ).toBe(3);
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.MCQ,
        marks: 1.5,
      }),
    ).toBe(1.5);
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.MCQ,
        marks: 0,
      }),
    ).toBe(0);
  });

  it('applies kind/type defaults when marks missing', () => {
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.MCQ,
        marks: null,
      }),
    ).toBe(5);
    expect(
      resolveQuestionMarks({
        kind: WorksheetQuestionKind.FREE_RESPONSE,
        marks: null,
        questionType: 'short',
      }),
    ).toBe(5);
  });
});

describe('suggestedMarksForPublish', () => {
  const baseQuestion = {
    id: 'q1',
    worksheetDraftId: 'w1',
    position: 0,
    kind: WorksheetQuestionKind.FREE_RESPONSE,
    questionRef: null,
    prompt: 'Solve',
    answer: null,
    marks: null,
    options: null,
    solution: null,
    sourceLabel: null,
    metadata: { questionType: 'short' },
    createdAt: new Date(),
    updatedAt: new Date(),
  } as WorksheetQuestion;

  it('uses edited marks for uploaded worksheets', () => {
    expect(
      suggestedMarksForPublish(
        { metadata: { mode: 'upload' } },
        { ...baseQuestion, marks: 3 },
      ),
    ).toBe(3);
  });

  it('falls back to 5 when marks are missing', () => {
    expect(
      suggestedMarksForPublish(
        { metadata: { mode: 'upload' } },
        { ...baseQuestion, marks: null },
      ),
    ).toBe(5);
  });

  it('still preserves quick-generate marks', () => {
    expect(
      suggestedMarksForPublish(
        { metadata: { mode: 'quick' } },
        { ...baseQuestion, marks: 1 },
      ),
    ).toBe(1);
  });
});
