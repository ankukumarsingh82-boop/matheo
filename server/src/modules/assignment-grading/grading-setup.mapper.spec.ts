import { WorksheetQuestionKind } from '@prisma/client';
import {
  attachMarkingPlanGenerationMeta,
  buildDeterministicMarkingPlans,
  buildGradingSetupFromWorksheetQuestions,
  detectQuestionMarkingType,
  isExamHeaderPrompt,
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
    expect(setup.markingPlans).toBeUndefined();
    expect(setup.markingPlansStatus).toBe('not_required');
  });

  it('attaches pending generation metadata', () => {
    const setup = attachMarkingPlanGenerationMeta({
      questions: [{ questionNumber: '1', questionLabel: 'Q1', question: 'x', confidence: 1 }],
      marks: [{ questionNumber: '1', maxMarks: 2 }],
    });
    expect(setup.markingPlansStatus).toBe('pending');
    expect(setup.markingPlansSource).toBe('deterministic');
  });

  it('builds deterministic marking plans that sum to max marks', () => {
    const setup = {
      questions: [
        { questionNumber: '1', questionLabel: 'Q1', question: 'Solve 2x=8', confidence: 1 },
        {
          questionNumber: '2',
          questionLabel: 'Q2',
          question: 'Pick prime: (a) 4 (b) 7 (c) 8 (d) 9',
          confidence: 1,
        },
      ],
      marks: [
        { questionNumber: '1', maxMarks: 4 },
        { questionNumber: '2', maxMarks: 1 },
      ],
    };
    const plans = buildDeterministicMarkingPlans(setup);
    expect(plans).toHaveLength(2);
    expect(detectQuestionMarkingType(setup.questions[1].question, 1)).toBe('MCQ');
    for (const plan of plans) {
      const stepSum = plan.steps.reduce((sum, step) => sum + step.marks, 0);
      expect(stepSum).toBeCloseTo(plan.maxMarks, 2);
    }
  });

  it('detects exam header prompts', () => {
    expect(
      isExamHeaderPrompt(
        'INNOVATION MATHEMATICS\nMakhan Colony\nm.m 35\n**Test (Differentiation)**',
      ),
    ).toBe(true);
    expect(isExamHeaderPrompt('If x = a cos^3 t, find dy/dx')).toBe(false);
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
