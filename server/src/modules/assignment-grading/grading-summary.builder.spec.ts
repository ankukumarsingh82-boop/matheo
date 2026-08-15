import {
  buildGradingSummary,
  buildRichStudentReportFromGrades,
  type StudentGradingReport,
} from './grading-summary.builder';

describe('buildRichStudentReportFromGrades', () => {
  it('falls back to studentReport modelSolution when grade marking wiped it', () => {
    const summary: StudentGradingReport = {
      scoreEarned: 2,
      scorePossible: 5,
      scorePercent: 40,
      letterBand: 'D',
      verdict: 'Keep practicing.',
      improvementFocus: 'Signs',
      items: [
        {
          questionNumber: '1',
          awardedMarks: 2,
          maxMarks: 5,
          feedback: 'Sign error',
          modelSolution: {
            steps: [
              { id: 's1', text: 'Differentiate carefully.' },
              { id: 's2', text: 'Answer is -1.' },
            ],
            finalAnswer: '-1',
            keyIdea: 'Chain rule signs',
          },
        },
      ],
    };

    const report = buildRichStudentReportFromGrades(summary, [
      {
        questionNumber: '1',
        prompt: 'Find dy/dx',
        maxMarks: 5,
        awardedMarks: 2,
        extractedAnswer: '(a)',
        studentWork: '…',
        confidence: 0.9,
        marking: {
          overallFeedback: 'Sign error',
        },
      },
    ]);

    expect(report).not.toBeNull();
    expect(report!.items[0].modelSolution?.steps).toHaveLength(2);
    expect(report!.items[0].modelSolution?.finalAnswer).toBe('-1');
  });

  it('prefers marking.modelSolution when present', () => {
    const summary: StudentGradingReport = {
      scoreEarned: 5,
      scorePossible: 5,
      scorePercent: 100,
      letterBand: 'A',
      verdict: 'Great',
      improvementFocus: 'Keep it up',
      items: [
        {
          questionNumber: '1',
          awardedMarks: 5,
          maxMarks: 5,
          feedback: 'Good',
          modelSolution: {
            steps: [{ id: 'old', text: 'stale' }],
            finalAnswer: 'stale',
          },
        },
      ],
    };

    const report = buildRichStudentReportFromGrades(summary, [
      {
        questionNumber: '1',
        prompt: 'Q',
        maxMarks: 5,
        awardedMarks: 5,
        extractedAnswer: '1',
        studentWork: '1',
        confidence: 1,
        marking: {
          overallFeedback: 'Good',
          modelSolution: {
            steps: [{ id: 's1', text: 'fresh' }],
            finalAnswer: '1',
          },
        },
      },
    ]);

    expect(report!.items[0].modelSolution?.steps[0].text).toBe('fresh');
  });

  it('orders grade items numerically so 2 comes before 10', () => {
    const report = buildRichStudentReportFromGrades(null, [
      {
        questionNumber: '1',
        prompt: 'Q1',
        maxMarks: 1,
        awardedMarks: 1,
        extractedAnswer: null,
        studentWork: null,
        confidence: 1,
        marking: {},
      },
      {
        questionNumber: '10',
        prompt: 'Q10',
        maxMarks: 1,
        awardedMarks: 1,
        extractedAnswer: null,
        studentWork: null,
        confidence: 1,
        marking: {},
      },
      {
        questionNumber: '2',
        prompt: 'Q2',
        maxMarks: 1,
        awardedMarks: 1,
        extractedAnswer: null,
        studentWork: null,
        confidence: 1,
        marking: {},
      },
    ]);

    expect(report!.items.map((item) => item.questionNumber)).toEqual(['1', '2', '10']);
  });

  it('orders by worksheet position when labels are jumbled', () => {
    const report = buildRichStudentReportFromGrades(null, [
      {
        questionNumber: '10',
        prompt: 'third on paper',
        maxMarks: 1,
        awardedMarks: 1,
        extractedAnswer: null,
        studentWork: null,
        confidence: 1,
        marking: {},
        position: 2,
      },
      {
        questionNumber: '1',
        prompt: 'first on paper',
        maxMarks: 1,
        awardedMarks: 1,
        extractedAnswer: null,
        studentWork: null,
        confidence: 1,
        marking: {},
        position: 0,
      },
      {
        questionNumber: '2',
        prompt: 'second on paper',
        maxMarks: 1,
        awardedMarks: 1,
        extractedAnswer: null,
        studentWork: null,
        confidence: 1,
        marking: {},
        position: 1,
      },
    ]);

    expect(report!.items.map((item) => item.questionNumber)).toEqual(['1', '2', '10']);
    expect(report!.items.map((item) => item.prompt)).toEqual([
      'first on paper',
      'second on paper',
      'third on paper',
    ]);
  });

  it('orders summary-only items numerically when grades are empty', () => {
    const summary: StudentGradingReport = {
      scoreEarned: 3,
      scorePossible: 3,
      scorePercent: 100,
      letterBand: 'A',
      verdict: 'Great',
      improvementFocus: 'Keep it up',
      items: [
        { questionNumber: '10', awardedMarks: 1, maxMarks: 1, feedback: '' },
        { questionNumber: '1', awardedMarks: 1, maxMarks: 1, feedback: '' },
        { questionNumber: '2', awardedMarks: 1, maxMarks: 1, feedback: '' },
      ],
    };

    const report = buildRichStudentReportFromGrades(summary, []);
    expect(report!.items.map((item) => item.questionNumber)).toEqual(['1', '2', '10']);
  });
});

describe('buildGradingSummary', () => {
  it('persists studentReport items in numeric question order', () => {
    const { studentReport } = buildGradingSummary({
      studentName: 'Ankit',
      assignmentTitle: 'HW',
      submittedAt: new Date('2026-07-31T10:00:00Z'),
      autoRelease: true,
      hasAnswerKey: true,
      items: [
        { questionNumber: '10', awardedMarks: 1, maxMarks: 1 },
        { questionNumber: '1', awardedMarks: 1, maxMarks: 1 },
        { questionNumber: '2', awardedMarks: 1, maxMarks: 1 },
      ],
    });

    expect(studentReport.items.map((item) => item.questionNumber)).toEqual(['1', '2', '10']);
  });

  it('includes clean prompt and diagramImageUrls on studentReport items', () => {
    const { studentReport } = buildGradingSummary({
      studentName: 'Ankit',
      assignmentTitle: 'HW',
      submittedAt: new Date('2026-07-31T10:00:00Z'),
      autoRelease: true,
      hasAnswerKey: true,
      items: [
        {
          questionNumber: '4',
          awardedMarks: 2,
          maxMarks: 2,
          prompt: 'Draw an angle of 140°',
          diagramImageUrls: ['https://cdn.example/diagram-4.png'],
        },
      ],
    });

    expect(studentReport.items[0].prompt).toBe('Draw an angle of 140°');
    expect(studentReport.items[0].prompt).not.toContain('degrees');
    expect(studentReport.items[0].diagramImageUrls).toEqual([
      'https://cdn.example/diagram-4.png',
    ]);
  });
});

describe('buildRichStudentReportFromGrades diagram fields', () => {
  it('passes diagramImageUrls from grades through to the report', () => {
    const report = buildRichStudentReportFromGrades(null, [
      {
        questionNumber: '4',
        prompt: 'Draw an angle of 140°',
        maxMarks: 2,
        awardedMarks: 2,
        extractedAnswer: null,
        studentWork: null,
        confidence: 0.9,
        marking: { overallFeedback: 'Good' },
        diagramImageUrls: ['https://cdn.example/diagram-4.png'],
      },
    ]);

    expect(report!.items[0].prompt).toBe('Draw an angle of 140°');
    expect(report!.items[0].diagramImageUrls).toEqual(['https://cdn.example/diagram-4.png']);
  });

  it('passes worksheet kind and questionType through to report items', () => {
    const report = buildRichStudentReportFromGrades(null, [
      {
        questionNumber: '1',
        prompt: 'Pick one',
        maxMarks: 1,
        awardedMarks: 1,
        extractedAnswer: '(b)',
        studentWork: null,
        confidence: 1,
        marking: {},
        kind: 'MCQ',
        questionType: 'mcq',
      },
      {
        questionNumber: '2',
        prompt: 'Solve',
        maxMarks: 2,
        awardedMarks: 1,
        extractedAnswer: 'x=3',
        studentWork: 'x = 3',
        confidence: 0.8,
        marking: {},
        kind: 'SHORT_ANSWER',
        questionType: 'short',
      },
    ]);

    expect(report!.items[0].kind).toBe('MCQ');
    expect(report!.items[0].questionType).toBe('mcq');
    expect(report!.items[1].kind).toBe('SHORT_ANSWER');
    expect(report!.items[1].questionType).toBe('short');
  });
});
