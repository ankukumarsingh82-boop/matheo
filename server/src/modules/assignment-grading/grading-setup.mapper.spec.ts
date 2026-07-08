import { WorksheetQuestionKind } from '@prisma/client';
import {
  buildGradingSetupFromWorksheetQuestions,
  questionNumberForWorksheetQuestion,
} from '../assignment-grading/grading-setup.mapper';

describe('grading-setup.mapper', () => {
  const baseQuestion = {
    id: 'q-1',
    worksheetDraftId: 'ws-1',
    position: 0,
    kind: WorksheetQuestionKind.MCQ,
    questionRef: null,
    prompt: 'What is 2+2?',
    answer: '4',
    marks: 1,
    options: null,
    solution: null,
    sourceLabel: null,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('maps position to question number', () => {
    expect(questionNumberForWorksheetQuestion(baseQuestion)).toBe('1');
  });

  it('builds corrector setup from worksheet questions', () => {
    const marks = new Map([[baseQuestion.id, 1]]);
    const setup = buildGradingSetupFromWorksheetQuestions([baseQuestion], marks);
    expect(setup.questions).toHaveLength(1);
    expect(setup.marks[0]).toEqual({ questionNumber: '1', maxMarks: 1 });
    expect(setup.questions[0].question).toBe('What is 2+2?');
  });
});
