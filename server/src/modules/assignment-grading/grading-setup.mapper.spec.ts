import { WorksheetQuestionKind } from '@prisma/client';
import {
  buildGradingSetupFromWorksheetQuestions,
  gradeLevelToClassNumber,
  isExamHeaderPrompt,
  normalizeModelSolution,
  parseQuestionSolution,
  modelSolutionBody,
  questionNumberForWorksheetQuestion,
  sanitizeGradingSetup,
  filterExamHeaderQuestions,
  stripDiagramCaptionFromPrompt,
  appendDiagramCaptionToStem,
  toExtractSetupQuestions,
  toMarkingSetup,
  toOcrSetupQuestions,
  optionalSetupFields,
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

  it('prefers metadata.originalQuestionNumber over position', () => {
    expect(
      questionNumberForWorksheetQuestion({
        ...baseQuestion,
        position: 5,
        questionRef: null,
        metadata: { originalQuestionNumber: '22' },
      }),
    ).toBe('22');
    expect(
      questionNumberForWorksheetQuestion({
        ...baseQuestion,
        position: 5,
        questionRef: null,
        metadata: { originalQuestionNumber: 21 },
      }),
    ).toBe('21');
  });

  it('dedupes duplicate paper numbers at setup build', () => {
    const a = {
      ...baseQuestion,
      id: 'q-a',
      position: 0,
      metadata: { originalQuestionNumber: '21' },
    };
    const b = {
      ...baseQuestion,
      id: 'q-b',
      position: 1,
      prompt: 'Other',
      metadata: { originalQuestionNumber: '21' },
    };
    const setup = buildGradingSetupFromWorksheetQuestions(
      [a, b],
      new Map([
        [a.id, 2],
        [b.id, 2],
      ]),
    );
    const numbers = setup.questions.map((question) => question.questionNumber);
    expect(numbers).toEqual(['21', '2']);
    expect(new Set(numbers).size).toBe(2);
  });

  it('builds corrector setup from worksheet questions', () => {
    const marks = new Map([[baseQuestion.id, 1]]);
    const setup = buildGradingSetupFromWorksheetQuestions([baseQuestion], marks);
    expect(setup.questions).toHaveLength(1);
    expect(setup.marks[0]).toEqual({ questionNumber: '1', maxMarks: 1 });
    expect(setup.questions[0].question).toBe('What is 2+2?');
  });

  it('includes classLevel on grading setup when classroom grade is provided', () => {
    expect(gradeLevelToClassNumber('CLASS_7')).toBe(7);
    expect(gradeLevelToClassNumber(null)).toBeUndefined();
    const marks = new Map([[baseQuestion.id, 1]]);
    const setup = buildGradingSetupFromWorksheetQuestions([baseQuestion], marks, 7);
    expect(setup.classLevel).toBe(7);
    const { setup: sanitized } = sanitizeGradingSetup(setup);
    expect(sanitized.classLevel).toBe(7);
  });

  it('omits subject when not provided so legacy rows stay math-default', () => {
    const marks = new Map([[baseQuestion.id, 1]]);
    const setup = buildGradingSetupFromWorksheetQuestions([baseQuestion], marks);
    expect(setup.subject).toBeUndefined();
    const { setup: sanitized } = sanitizeGradingSetup({
      questions: setup.questions,
      marks: setup.marks,
    });
    expect(sanitized.subject).toBeUndefined();
  });

  it('persists science as the stored class subject, not a dropped field', () => {
    const marks = new Map([[baseQuestion.id, 1]]);
    const setup = buildGradingSetupFromWorksheetQuestions([baseQuestion], marks, 10, 'science');
    expect(setup.subject).toBe('science');
    const { setup: sanitized } = sanitizeGradingSetup(setup);
    expect(sanitized.subject).toBe('science');
    expect(sanitized.classLevel).toBe(10);
  });

  it('strips trailing diagram captions from student-facing prompts', () => {
    const caption = 'A ray from O with angle 140 degrees.';
    expect(stripDiagramCaptionFromPrompt(`Draw 140°.\n\n${caption}`, caption)).toBe('Draw 140°.');
    expect(stripDiagramCaptionFromPrompt(caption, caption)).toBe('');
    expect(stripDiagramCaptionFromPrompt('Draw 140°.', caption)).toBe('Draw 140°.');
    expect(stripDiagramCaptionFromPrompt('Draw 140°.', '')).toBe('Draw 140°.');
    expect(stripDiagramCaptionFromPrompt(`Draw 140°.\n\n${caption}\n\nextra`, caption)).toBe(
      `Draw 140°.\n\n${caption}\n\nextra`,
    );
  });

  it('appends MCQ options to the grading-setup question text', () => {
    const mcq = {
      ...baseQuestion,
      id: 'q-mcq',
      prompt:
        'Given below is the picture of the Olympic rings. Total area of all the dotted regions is',
      options: {
        choices: [
          { key: 'A', text: '4[π/12 - √3/4] cm^2' },
          { key: 'B', text: '[π/6 - √3/4] cm^2' },
          { key: 'C', text: '4[π/6 - √3/4] cm^2' },
          { key: 'D', text: '8[π/6 - √3/4] cm^2' },
        ],
      },
      metadata: { originalQuestionNumber: '7', questionType: 'mcq' },
    };
    const setup = buildGradingSetupFromWorksheetQuestions(
      [mcq],
      new Map([[mcq.id, 1]]),
    );
    expect(setup.questions[0].questionNumber).toBe('7');
    expect(setup.questions[0].question).toContain('dotted regions is');
    expect(setup.questions[0].question).toContain('(A) 4[π/12 - √3/4] cm^2');
    expect(setup.questions[0].question).toContain('(D) 8[π/6 - √3/4] cm^2');
  });

  it('assembles Q4-style MCQ stems with (A)–(D) choice lines for solve and mark', () => {
    const q4 = {
      ...baseQuestion,
      id: 'q-4',
      prompt: 'A number is called a supercell when:',
      kind: WorksheetQuestionKind.MCQ,
      options: {
        choices: [
          { key: 'A', text: 'it is greater than all its neighbours' },
          { key: 'B', text: 'it is smaller than all its neighbours' },
          { key: 'C', text: 'it is equal to the sum of its neighbours' },
          { key: 'D', text: 'it is a prime number' },
        ],
      },
      metadata: { originalQuestionNumber: '4', questionType: 'mcq' },
    };
    const setup = buildGradingSetupFromWorksheetQuestions(
      [q4],
      new Map([[q4.id, 1]]),
    );
    expect(setup.questions[0].question).toContain('A number is called a supercell when:');
    expect(setup.questions[0].question).toContain('(A) it is greater than all its neighbours');
    expect(setup.questions[0].question).toContain('(B) it is smaller than all its neighbours');
    expect(setup.questions[0].question).toContain('(C) it is equal to the sum of its neighbours');
    expect(setup.questions[0].question).toContain('(D) it is a prime number');
  });

  it('keeps Q10 lettered Make/Find parts in the assembled stem', () => {
    const q10Prompt = [
      'Use the digits 3, 5, 7, 9 only once.',
      '(a) Make the largest number',
      '(b) Make the smallest number',
      '(c) Find the difference of the two numbers',
    ].join('\n');
    const q10 = {
      ...baseQuestion,
      id: 'q-10',
      prompt: q10Prompt,
      kind: WorksheetQuestionKind.SHORT_ANSWER,
      options: null,
      metadata: { originalQuestionNumber: '10' },
    };
    const setup = buildGradingSetupFromWorksheetQuestions(
      [q10],
      new Map([[q10.id, 3]]),
    );
    expect(setup.questions[0].question).toContain('(a) Make the largest number');
    expect(setup.questions[0].question).toContain('(b) Make the smallest number');
    expect(setup.questions[0].question).toContain('(c) Find the difference of the two numbers');
    expect(setup.questions[0].question).not.toMatch(/^\(A\)/m);
  });

  it('detects exam header prompts', () => {
    expect(
      isExamHeaderPrompt(
        'INNOVATION MATHEMATICS\nMakhan Colony\nm.m 35\n**Test (Differentiation)**',
      ),
    ).toBe(true);
    expect(isExamHeaderPrompt('If x = a cos^3 t, find dy/dx')).toBe(false);
    expect(isExamHeaderPrompt('PHYSICS\nTime : 3 Hours\nMaximum Marks : 70')).toBe(true);
    expect(isExamHeaderPrompt("State Ohm’s law. Draw a circuit diagram to verify it.")).toBe(
      false,
    );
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
      solution: '(c) 4',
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
      solution: '42',
      finalAnswer: '42',
      keyIdea: 'Use Pythagoras',
    });
  });

  it('prefers continuous solution text and synthesizes a step when steps are missing', () => {
    expect(
      parseQuestionSolution({
        solution: 'Using the chain rule, dy/dx = 2x.',
        steps: [],
        finalAnswer: '2x',
        keyIdea: 'Chain rule',
      }),
    ).toEqual({
      steps: [{ id: 's1', text: 'Using the chain rule, dy/dx = 2x.' }],
      solution: 'Using the chain rule, dy/dx = 2x.',
      finalAnswer: '2x',
      keyIdea: 'Chain rule',
    });
  });

  it('joins legacy steps when continuous solution is absent', () => {
    const parsed = parseQuestionSolution({
      steps: [
        { id: 's1', text: 'First.' },
        { id: 's2', text: 'Second.' },
      ],
      finalAnswer: '1',
      keyIdea: null,
    });
    expect(parsed?.solution).toBe('First.\n\nSecond.');
    expect(parsed?.steps).toHaveLength(2);
    expect(
      modelSolutionBody({
        steps: [
          { id: 's1', text: 'First.' },
          { id: 's2', text: 'Second.' },
        ],
      }),
    ).toBe('First.\n\nSecond.');
  });

  it('filters headers and keeps surviving paper numbers', () => {
    const header = {
      ...baseQuestion,
      id: 'q-header',
      position: 0,
      prompt: 'INNOVATION MATHEMATICS\nTest (Differentiation) MM: 35',
      marks: 5,
      metadata: { originalQuestionNumber: '1' },
    };
    const math = {
      ...baseQuestion,
      id: 'q-math',
      position: 1,
      prompt: 'If x = a cos^3 t, find dy/dx',
      marks: 5,
      metadata: { originalQuestionNumber: '2' },
    };
    const marks = new Map([
      [header.id, 5],
      [math.id, 5],
    ]);
    const setup = buildGradingSetupFromWorksheetQuestions([header, math], marks);
    expect(setup.questions).toHaveLength(1);
    expect(setup.questions[0].questionNumber).toBe('2');
    expect(setup.questions[0].question).toContain('cos^3');

    const { questionNumberMap, setup: sanitized } = sanitizeGradingSetup({
      questions: [
        { questionNumber: '1', questionLabel: 'Q1', question: header.prompt, confidence: 1 },
        { questionNumber: '2', questionLabel: 'Q2', question: math.prompt, confidence: 1 },
      ],
      marks: [
        { questionNumber: '1', maxMarks: 5 },
        { questionNumber: '2', maxMarks: 5 },
      ],
    });
    expect(sanitized.questions).toHaveLength(1);
    expect(sanitized.questions[0].questionNumber).toBe('2');
    expect(questionNumberMap.get('2')).toBe('2');
    expect(questionNumberMap.has('1')).toBe(false);
  });

  it('strips [TABLE] wrappers but keeps markdown cells for the marker', () => {
    const prompt = [
      'Complete the frequency table.',
      '[TABLE]',
      '| Sweet | Tally Marks | Number |',
      '| --- | --- | --- |',
      String.raw`| Jalebi | \|\|\|\|/ | 6 |`,
      '| Barfi | ●●● | ______ |',
      '[/TABLE]',
      'Find the missing value.',
    ].join('\n');
    const setup = buildGradingSetupFromWorksheetQuestions(
      [{ ...baseQuestion, prompt, kind: WorksheetQuestionKind.SHORT_ANSWER }],
      new Map([[baseQuestion.id, 2]]),
    );
    expect(setup.questions[0].question).not.toMatch(/\[TABLE\]/i);
    expect(setup.questions[0].question).toContain('| Jalebi |');
    expect(setup.questions[0].question).toContain('______');
    expect(setup.questions[0].question).toContain('●●●');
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
    expect(filtered[0].questionNumber).toBe('2');
    expect(filtered[0].body).toContain('cos^3');
  });

  it('does not treat a data-handling “come to school” stem as an exam header', () => {
    expect(
      isExamHeaderPrompt(
        'A teacher asked 20 students how they come to school. The data is:\nBus – 8, Bicycle – 5, Walking – 4, Car – 3',
      ),
    ).toBe(false);
  });

  it('keeps paper-figure captions off OCR stems and on extract/mark payloads', () => {
    const caption =
      'The figure shows one broken polyline made of four connected line segments.';
    const stem = 'Name the line segments in Figure.';
    expect(appendDiagramCaptionToStem(stem, caption)).toBe(`${stem}\n\n${caption}`);
    expect(appendDiagramCaptionToStem(stem, '')).toBe(stem);
    expect(appendDiagramCaptionToStem('', caption)).toBe(caption);

    const questions = [
      {
        questionNumber: '4',
        questionLabel: 'Q4',
        question: stem,
        confidence: 1,
        diagramCaption: caption,
        referenceImages: [
          { mimeType: 'image/png', dataBase64: 'aaaa', label: 'fig-1' },
        ],
        solution: { steps: [{ id: 's1', text: 'LM' }], finalAnswer: 'LM' },
      },
    ];

    const ocrQuestions = toOcrSetupQuestions(questions);
    expect(ocrQuestions).toHaveLength(1);
    expect(ocrQuestions[0].question).toBe(stem);
    expect(ocrQuestions[0].question).not.toContain('broken polyline');
    expect(ocrQuestions[0]).not.toHaveProperty('diagramCaption');
    expect(ocrQuestions[0]).not.toHaveProperty('solution');
    expect(ocrQuestions[0]).not.toHaveProperty('referenceImages');

    const extractQuestions = toExtractSetupQuestions(questions);
    expect(extractQuestions[0].question).toContain(stem);
    expect(extractQuestions[0].question).toContain('broken polyline');
    expect(extractQuestions[0]).not.toHaveProperty('diagramCaption');
    expect(extractQuestions[0]).not.toHaveProperty('referenceImages');

    const marking = toMarkingSetup({
      questions,
      marks: [{ questionNumber: '4', maxMarks: 1 }],
    });
    expect(marking.questions[0].question).toContain(stem);
    expect(marking.questions[0].question).toContain('broken polyline');
    expect(marking.questions[0].referenceImages).toEqual(questions[0].referenceImages);
    expect(marking.questions[0]).not.toHaveProperty('diagramCaption');
  });

  it('keeps classLevel and subject on OCR/extract/mark payloads', () => {
    expect(optionalSetupFields({ questions: [], marks: [] })).toEqual({});
    expect(
      optionalSetupFields({
        questions: [],
        marks: [],
        classLevel: 12,
        subject: 'physics',
      }),
    ).toEqual({ classLevel: 12, subject: 'physics' });

    const marking = toMarkingSetup({
      questions: [{ questionNumber: '1', questionLabel: 'Q1', question: 'Find g', confidence: 1 }],
      marks: [{ questionNumber: '1', maxMarks: 2 }],
      classLevel: 12,
      subject: 'science',
    });
    expect(marking.subject).toBe('science');
    expect(marking.classLevel).toBe(12);
  });
});
