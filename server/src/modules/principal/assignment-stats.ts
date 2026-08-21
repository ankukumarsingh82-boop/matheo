import { AssignmentSubmissionStatus } from '@prisma/client';

export type RankedStudent = {
  rank: number | null;
  studentId: string;
  name: string;
  marksScored: number | null;
  maxMarks: number | null;
  pct: number | null;
  status: string;
};

const SUBMITTED_STATUSES: AssignmentSubmissionStatus[] = [
  AssignmentSubmissionStatus.SUBMITTED,
  AssignmentSubmissionStatus.GRADED,
  AssignmentSubmissionStatus.RETURNED,
];

export function isSubmittedStatus(status: AssignmentSubmissionStatus) {
  return SUBMITTED_STATUSES.includes(status);
}

export function scorePct(marksScored: number, maxMarks: number | null | undefined) {
  if (!maxMarks) return 0;
  return (marksScored / maxMarks) * 100;
}

export function competitionRank(pcts: number[]): number[] {
  const ranks: number[] = [];
  let lastPct: number | null = null;
  let lastRank = 0;
  pcts.forEach((pct, index) => {
    if (lastPct === null || pct !== lastPct) {
      lastRank = index + 1;
      lastPct = pct;
    }
    ranks.push(lastRank);
  });
  return ranks;
}

export function buildAssignmentRanking(args: {
  enrollments: Array<{ student: { id: string; name: string } }>;
  submissions: Array<{
    studentId: string;
    status: AssignmentSubmissionStatus;
    marksScored: number | null;
    maxMarks: number | null;
  }>;
}): RankedStudent[] {
  const submissionByStudent = new Map(args.submissions.map((row) => [row.studentId, row]));
  const graded: RankedStudent[] = [];
  const pending: RankedStudent[] = [];

  for (const enrollment of args.enrollments) {
    const submission = submissionByStudent.get(enrollment.student.id);
    const marksScored = submission?.marksScored ?? null;
    const maxMarks = submission?.maxMarks ?? null;
    if (marksScored != null) {
      graded.push({
        rank: 0,
        studentId: enrollment.student.id,
        name: enrollment.student.name,
        marksScored,
        maxMarks,
        pct: scorePct(marksScored, maxMarks),
        status: 'Graded',
      });
      continue;
    }
    const submitted = submission ? isSubmittedStatus(submission.status) : false;
    pending.push({
      rank: null,
      studentId: enrollment.student.id,
      name: enrollment.student.name,
      marksScored: null,
      maxMarks,
      pct: null,
      status: submitted ? 'Submitted, grading pending' : 'Not submitted',
    });
  }

  graded.sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
  const ranks = competitionRank(graded.map((row) => row.pct ?? 0));
  graded.forEach((row, index) => {
    row.rank = ranks[index] ?? index + 1;
  });
  return [...graded, ...pending];
}
