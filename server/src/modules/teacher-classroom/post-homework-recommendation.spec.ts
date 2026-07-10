import { PostHomeworkRecommendationService } from './post-homework-recommendation.service';

describe('PostHomeworkRecommendationService', () => {
  const service = new PostHomeworkRecommendationService();

  it('returns rework recommendation when lost marks include a specific focus', () => {
    const recommendations = service.recommend({
      assignmentTitle: 'Linear Equations Set 1',
      nextOpportunity: 'Check calculations before submitting.',
      masteryCaptureReady: false,
      gradingSummary: {
        lostMarks: [
          {
            questionNumber: '3',
            awarded: 0,
            max: 4,
            reason: 'Sign error in the final step when isolating x.',
          },
        ],
      } as never,
      questionGrades: [],
    });

    expect(recommendations).toHaveLength(1);
    expect(recommendations[0]?.type).toBe('rework_question');
    expect(recommendations[0]?.label).toBe('Rework Question 3');
    expect(recommendations[0]?.confidence).toBe('high');
  });

  it('returns no recommendations when evidence is too vague', () => {
    const recommendations = service.recommend({
      assignmentTitle: 'Set 1',
      nextOpportunity: 'Good job',
      masteryCaptureReady: false,
      gradingSummary: {
        lostMarks: [{ questionNumber: '1', awarded: 0, max: 2, reason: 'Missed' }],
      } as never,
      questionGrades: [],
    });

    expect(recommendations).toHaveLength(0);
  });

  it('does not emit concept drills until mastery capture is ready', () => {
    const recommendations = service.recommend({
      assignmentTitle: 'Set 1',
      nextOpportunity: 'Show intermediate algebra steps clearly.',
      masteryCaptureReady: false,
      gradingSummary: null,
      questionGrades: [
        {
          questionNumber: '2',
          awardedMarks: 1,
          maxMarks: 4,
          marking: { improvementFocus: 'Show intermediate steps when transposing terms.' },
        },
      ],
    });

    expect(recommendations.every((item) => item.type !== 'concept_drill')).toBe(true);
  });
});
