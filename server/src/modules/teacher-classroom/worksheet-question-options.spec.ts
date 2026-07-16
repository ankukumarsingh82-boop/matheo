import {
  mapStudentAssignmentQuestion,
  mapStudentAssignmentQuestions,
  normalizeQuestionOptionsForStorage,
  parseWorksheetQuestionOptions,
  resolveStudentAssignmentQuestions,
} from './worksheet-question-options';

describe('parseWorksheetQuestionOptions', () => {
  const kbOptions = [
    { key: 'A', text: '$24$' },
    { key: 'B', text: '$12$' },
    { key: 'C', text: '$36$' },
    { key: 'D', text: '$48$' },
  ];

  it('parses KB array format', () => {
    expect(parseWorksheetQuestionOptions(kbOptions, 'Pick one', 'mcq')).toEqual(kbOptions);
  });

  it('parses choices wrapper', () => {
    expect(parseWorksheetQuestionOptions({ choices: kbOptions }, 'Pick one', 'mcq')).toEqual(kbOptions);
  });

  it('parses option_text rows', () => {
    expect(
      parseWorksheetQuestionOptions(
        [
          { option: 'A', option_text: 'First' },
          { option: 'B', option_text: 'Second' },
          { option: 'C', option_text: 'Third' },
          { option: 'D', option_text: 'Fourth' },
        ],
        'Pick one',
        'mcq',
      ),
    ).toEqual([
      { key: 'A', text: 'First' },
      { key: 'B', text: 'Second' },
      { key: 'C', text: 'Third' },
      { key: 'D', text: 'Fourth' },
    ]);
  });

  it('extracts options from body when options field is empty', () => {
    const body = 'What is 2+2?\n(A) 3\n(B) 4\n(C) 5\n(D) 6';
    expect(parseWorksheetQuestionOptions(null, body, 'mcq')).toEqual([
      { key: 'A', text: '3' },
      { key: 'B', text: '4' },
      { key: 'C', text: '5' },
      { key: 'D', text: '6' },
    ]);
  });

  it('extracts lowercase qquad-separated mcq options even without mcq type', () => {
    const body =
      'If x = a cos t then dy/dx is a) -1 \\qquad b) -1/\\sqrt{3} \\qquad c) -\\sqrt{3} \\qquad d) 1';
    expect(parseWorksheetQuestionOptions(null, body, 'short_answer')).toEqual([
      { key: 'A', text: '-1' },
      { key: 'B', text: '-1/\\sqrt{3}' },
      { key: 'C', text: '-\\sqrt{3}' },
      { key: 'D', text: '1' },
    ]);
  });

  it('treats MCQ kind as mcq for body extraction', () => {
    const body = 'Find x.\n(A) 1\n(B) 2\n(C) 3\n(D) 4';
    expect(parseWorksheetQuestionOptions(null, body, undefined, 'MCQ')).toHaveLength(4);
  });
});

describe('normalizeQuestionOptionsForStorage', () => {
  it('stores MCQ options in choices format', () => {
    const result = normalizeQuestionOptionsForStorage(
      [{ key: 'A', text: 'One' }, { key: 'B', text: 'Two' }],
      'Pick one',
      'mcq',
      'MCQ',
    );
    expect(result.options).toEqual({
      choices: [{ key: 'A', text: 'One' }, { key: 'B', text: 'Two' }],
    });
  });

  it('detects mcq from qquad body and strips options from prompt', () => {
    const prompt =
      'If y = x then dy/dx is a) 1 \\qquad b) 0 \\qquad c) x^2 \\qquad d) 1';
    const result = normalizeQuestionOptionsForStorage(null, prompt, 'short_answer', 'FREE_RESPONSE');
    expect(result.options?.choices).toHaveLength(4);
    expect(result.prompt).toBe('If y = x then dy/dx is');
    expect(result.prompt).not.toContain('\\qquad');
  });
});

describe('mapStudentAssignmentQuestions', () => {
  it('maps worksheet questions for student view without answers', () => {
    const mapped = mapStudentAssignmentQuestions(
      [
        {
          position: 0,
          kind: 'MCQ',
          prompt: 'What is 2+2?',
          marks: 1,
          sourceLabel: 'KB',
          options: { choices: [{ key: 'A', text: '3' }, { key: 'B', text: '4' }] },
          metadata: { questionType: 'mcq', sectionId: 'section-a', sectionLabel: 'Section A' },
        },
      ],
      {
        sections: [{ id: 'section-a', label: 'Section A — MCQ' }],
      },
    );

    expect(mapped).toEqual([
      {
        position: 0,
        kind: 'MCQ',
        prompt: 'What is 2+2?',
        marks: 1,
        sourceLabel: 'KB',
        questionType: 'mcq',
        sectionLabel: 'Section A',
        options: [{ key: 'A', text: '3' }, { key: 'B', text: '4' }],
        diagramSvg: null,
        diagramText: null,
        diagrams: [],
      },
    ]);
  });

  it('falls back to section question type when metadata omits questionType', () => {
    const mapped = mapStudentAssignmentQuestion(
      {
        position: 0,
        kind: 'MCQ',
        prompt: 'Pick one',
        marks: 1,
        sourceLabel: null,
        options: { choices: [{ key: 'A', text: 'Yes' }, { key: 'B', text: 'No' }] },
        metadata: { sectionId: 'section-a' },
      },
      {
        sections: [{ id: 'section-a', label: 'Section A', questionType: 'mcq' }],
      },
    );

    expect(mapped.options).toHaveLength(2);
    expect(mapped.questionType).toBe('mcq');
  });
});

describe('resolveStudentAssignmentQuestions', () => {
  it('loads missing MCQ options from KB by question ref', async () => {
    const mapped = await resolveStudentAssignmentQuestions(
      [
        {
          position: 0,
          kind: 'MCQ',
          prompt: 'Pick one',
          marks: 1,
          sourceLabel: 'KB',
          questionRef: 'kb-q-1',
          options: null,
          metadata: { questionType: 'mcq' },
        },
      ],
      null,
      async () => [{ key: 'A', text: 'One' }, { key: 'B', text: 'Two' }],
    );

    expect(mapped[0].options).toEqual([
      { key: 'A', text: 'One' },
      { key: 'B', text: 'Two' },
    ]);
  });
});
