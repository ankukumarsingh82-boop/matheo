import {
  mapStudentAssignmentQuestion,
  mapStudentAssignmentQuestions,
  normalizeQuestionOptionsForStorage,
  parseOrBranches,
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

  it('does not truncate interval options when falling back to label boundaries', () => {
    const prompt =
      'Find the set.\n(A) x \\in (-7, 11)\n(B) x \\in [-7, 11]\n(C) x \\in (-7, 11]\n(D) x \\in [-7, 11)';
    const result = normalizeQuestionOptionsForStorage(null, prompt, 'short_answer', 'FREE_RESPONSE');
    expect(result.options?.choices).toEqual([
      { key: 'A', text: 'x \\in (-7, 11)' },
      { key: 'B', text: 'x \\in [-7, 11]' },
      { key: 'C', text: 'x \\in (-7, 11]' },
      { key: 'D', text: 'x \\in [-7, 11)' },
    ]);
  });

  it('repairs delimiter-damaged stored options from the prompt body', () => {
    const prompt =
      'If $x < 7$, then \\(A) \\ -x < -7\\) \\qquad \\(B) -x \\le -7\\) \\qquad \\(C) -x > -7\\) \\qquad \\(D) -x \\ge -7\\)';
    const damaged = [
      { key: 'A', text: '\\ -x < -7\\)' },
      { key: 'B', text: '-x \\le -7' },
      { key: 'C', text: '-x > -7' },
      { key: 'D', text: '-x \\ge -7' },
    ];
    const result = normalizeQuestionOptionsForStorage(damaged, prompt, 'mcq', 'MCQ');
    expect(result.options?.choices?.[0]).toEqual({ key: 'A', text: '-x < -7' });
    expect(result.prompt).toBe('If $x < 7$, then');
  });

  it('persists teacher/AI assertion-reason options instead of the canned rubric', () => {
    const prompt =
      'Assertion (A) : The impurities in p-type Si are not pentavalent atoms. Reason (R) : The hole density in valence band in p-type semiconductor is almost equal to the acceptor density.';
    const custom = [
      { key: 'A', text: 'Custom A wording' },
      { key: 'B', text: 'Custom B wording' },
      { key: 'C', text: 'Custom C wording' },
      { key: 'D', text: 'Custom D wording' },
    ];
    const result = normalizeQuestionOptionsForStorage(custom, prompt, 'mcq', 'MCQ');
    expect(result.prompt).toContain('valence band');
    expect(result.options?.choices).toEqual(custom);
  });

  it('keeps Correct Print MCQ options when the stem still has qquad labels', () => {
    const prompt =
      'If $x < 7$, then a) old-a \\qquad b) old-b \\qquad c) old-c \\qquad d) old-d';
    const repaired = [
      { key: 'A', text: '-x < -7' },
      { key: 'B', text: '-x \\le -7' },
      { key: 'C', text: '-x > -7' },
      { key: 'D', text: '-x \\ge -7' },
    ];
    const result = normalizeQuestionOptionsForStorage(repaired, prompt, 'mcq', 'MCQ');
    expect(result.options?.choices).toEqual(repaired);
    expect(result.prompt).toContain('If $x < 7$, then');
    expect(result.prompt).not.toContain('old-a');
  });

  it('does not promote a long-answer with (a)/(b) parts to MCQ', () => {
    const prompt = `(a) Derive the expression for the magnetic field near the centre of a long solenoid carrying current I.
(b) A charged particle moving with velocity v enters a region of uniform magnetic field B. Would the particle gain any energy? Explain.`;
    const result = normalizeQuestionOptionsForStorage(null, prompt, 'long_answer', 'LONG_ANSWER');
    expect(result.options).toBeNull();
    expect(result.prompt).toBe(prompt);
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
        diagramImageUrls: [],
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

  it('keeps image-only diagrams and strips [FIG_n] from student prompts', () => {
    const mapped = mapStudentAssignmentQuestion(
      {
        position: 0,
        kind: 'FREE_RESPONSE',
        prompt: 'Look at [FIG_1] and find the area.',
        marks: 2,
        sourceLabel: null,
        options: null,
        metadata: {
          diagrams: [
            {
              label: 'Fig. 1',
              diagramText: '',
              diagramSvg: null,
              diagramImageUrl: '/uploads/fig1.png',
              diagramVerifyStatus: 'skipped',
            },
          ],
          diagramImageUrls: ['/uploads/fig1.png'],
          diagramText: 'secret caption for graders',
        },
      },
    );

    expect(mapped.prompt).toBe('Look at and find the area.');
    expect(mapped.diagramText).toBeNull();
    expect(mapped.diagrams).toHaveLength(1);
    expect(mapped.diagrams[0].diagramImageUrl).toBe('/uploads/fig1.png');
    expect(mapped.diagrams[0].diagramText).toBeNull();
  });

  it('passes internal-choice OR branches through to the student DTO', () => {
    const mapped = mapStudentAssignmentQuestion({
      position: 0,
      kind: 'FREE_RESPONSE',
      prompt: 'Prove A OR Prove B',
      marks: 6,
      sourceLabel: null,
      options: null,
      metadata: {
        orBranches: [
          { label: '(i)', text: 'Prove that $\\vec{a}$ is parallel to $\\vec{b}$.' },
          { label: '(ii)', text: 'Find $\\vec{a}\\cdot\\vec{b}$.' },
        ],
      },
    });

    expect(mapped.orBranches).toEqual([
      { label: '(i)', text: 'Prove that $\\vec{a}$ is parallel to $\\vec{b}$.' },
      { label: '(ii)', text: 'Find $\\vec{a}\\cdot\\vec{b}$.' },
    ]);
  });
});

describe('parseOrBranches', () => {
  it('requires two non-empty branches', () => {
    expect(parseOrBranches([{ text: 'only one' }])).toBeUndefined();
    expect(parseOrBranches([{ text: 'A' }, { text: '' }])).toBeUndefined();
    expect(parseOrBranches([{ text: 'A' }, { text: 'B' }])).toEqual([
      { label: '(i)', text: 'A' },
      { label: '(ii)', text: 'B' },
    ]);
    expect(
      parseOrBranches([
        { label: 'A', text: 'Prove' },
        { label: 'B', text: 'Let p, q, r', subParts: ['(i) composite'] },
      ]),
    ).toEqual([
      { label: 'A', text: 'Prove' },
      { label: 'B', text: 'Let p, q, r', subParts: ['(i) composite'] },
    ]);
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
