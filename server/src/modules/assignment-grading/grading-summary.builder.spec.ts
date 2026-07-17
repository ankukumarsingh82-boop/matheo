import {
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
          // modelSolution intentionally missing (post-capture wipe)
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
});
