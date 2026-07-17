import { WorksheetQuestionKind } from '@prisma/client';
import {
  buildGradingSetupFromWorksheetQuestions,
  isExamHeaderPrompt,
  normalizeModelSolution,
  parseQuestionSolution,
  questionNumberForWorksheetQuestion,
  sanitizeGradingSetup,
  filterExamHeaderQuestions,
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

  it('detects exam header prompts', () => {
    expect(
      isExamHeaderPrompt(
        'INNOVATION MATHEMATICS\nMakhan Colony\nm.m 35\n**Test (Differentiation)**',
      ),
    ).toBe(true);
    expect(isExamHeaderPrompt('If x = a cos^3 t, find dy/dx')).toBe(false);
  });

  it('synthesizes minimal steps from finalAnswer when steps are empty', () => {
    expect(
      parseQuestionSolution({
        steps: [],
        finalAnswer: '(c) 4',
        keyIdea: null,
      }),
    ).toEqual({
      steps: [{ id: 'answer', text: '(c) 4' }],
      finalAnswer: '(c) 4',
      keyIdea: null,
    });
    expect(
      normalizeModelSolution({
        steps: [],
        finalAnswer: '42',
        keyIdea: 'Use Pythagoras',
      }),
    ).toEqual({
      steps: [{ id: 'answer', text: '42' }],
      finalAnswer: '42',
      keyIdea: 'Use Pythagoras',
    });
  });

  it('filters headers and renumbers gradable questions', () => {
    const header = {
      ...baseQuestion,
      id: 'q-header',
      position: 0,
      prompt: 'INNOVATION MATHEMATICS\nTest (Differentiation) MM: 35',
      marks: 5,
    };
    const math = {
      ...baseQuestion,
      id: 'q-math',
      position: 1,
      prompt: 'If x = a cos^3 t, find dy/dx',
      marks: 5,
    };
    const marks = new Map([
      [header.id, 5],
      [math.id, 5],
    ]);
    const setup = buildGradingSetupFromWorksheetQuestions([header, math], marks);
    expect(setup.questions).toHaveLength(1);
    expect(setup.questions[0].questionNumber).toBe('1');
    expect(setup.questions[0].question).toContain('cos^3');

    const { questionNumberMap } = sanitizeGradingSetup({
      questions: [
        { questionNumber: '1', questionLabel: 'Q1', question: header.prompt, confidence: 1 },
        { questionNumber: '2', questionLabel: 'Q2', question: math.prompt, confidence: 1 },
      ],
      marks: [
        { questionNumber: '1', maxMarks: 5 },
        { questionNumber: '2', maxMarks: 5 },
      ],
    });
    expect(questionNumberMap.get('1')).toBe('2');
  });

  it('filters exam header bodies from extracted worksheet questions', () => {
    const filtered = filterExamHeaderQuestions([
      {
        body: 'INNOVATION MATHEMATICS\nMakhan Colony\nm.m 35\nTest (Differentiation)',
        questionNumber: '1',
      },
      {
        body: 'If x = a cos^3 t, find dy/dx',
        questionNumber: '2',
      },
    ]);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].questionNumber).toBe('1');
    expect(filtered[0].body).toContain('cos^3');
  });
});
