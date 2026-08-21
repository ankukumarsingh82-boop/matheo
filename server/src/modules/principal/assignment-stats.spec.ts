import { AssignmentSubmissionStatus } from '@prisma/client';
import { buildAssignmentRanking, competitionRank } from './assignment-stats';

describe('assignment ranking', () => {
  it('uses competition ranking for ties (1,1,3)', () => {
    expect(competitionRank([100, 100, 80])).toEqual([1, 1, 3]);
  });

  it('ranks graded students then lists pending and missing', () => {
    const ranking = buildAssignmentRanking({
      enrollments: [
        { student: { id: 'a', name: 'Asha' } },
        { student: { id: 'b', name: 'Bala' } },
        { student: { id: 'c', name: 'Chetna' } },
        { student: { id: 'd', name: 'Dev' } },
      ],
      submissions: [
        { studentId: 'a', status: AssignmentSubmissionStatus.GRADED, marksScored: 8, maxMarks: 10 },
        { studentId: 'b', status: AssignmentSubmissionStatus.GRADED, marksScored: 8, maxMarks: 10 },
        { studentId: 'c', status: AssignmentSubmissionStatus.SUBMITTED, marksScored: null, maxMarks: 10 },
      ],
    });
    expect(ranking.map((row) => ({ id: row.studentId, rank: row.rank, status: row.status }))).toEqual([
      { id: 'a', rank: 1, status: 'Graded' },
      { id: 'b', rank: 1, status: 'Graded' },
      { id: 'c', rank: null, status: 'Submitted, grading pending' },
      { id: 'd', rank: null, status: 'Not submitted' },
    ]);
  });
});
