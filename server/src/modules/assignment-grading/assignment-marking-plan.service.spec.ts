import { AssignmentMarkingPlanService } from './assignment-marking-plan.service';
import type { CorrectorGradingSetup } from './grading-setup.mapper';

describe('AssignmentMarkingPlanService', () => {
  const setup: CorrectorGradingSetup = {
    questions: [{ questionNumber: '1', questionLabel: 'Q1', question: 'Solve 2x=8', confidence: 1 }],
    marks: [{ questionNumber: '1', maxMarks: 4 }],
    markingPlansStatus: 'not_required',
  };

  it('returns setup immediately without waiting for publish-time plans', async () => {
    const service = new AssignmentMarkingPlanService();
    const result = await service.ensureReadyForGrading('assignment-1', setup);
    expect(result).toBe(setup);
  });
});
