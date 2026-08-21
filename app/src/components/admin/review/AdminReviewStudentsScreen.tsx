import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../../lib/api';
import { ReviewShell, ReviewTable } from './ReviewShell';

type StudentsResponse = {
  worksheet: {
    id: string;
    title: string;
    assignmentId: string | null;
    classRoom: {
      id: string;
      name: string;
      teacher: { id: string; name: string | null; email: string } | null;
    };
  };
  items: Array<{
    student: { id: string; name: string | null; email: string };
    notSubmitted: boolean;
    label: string | null;
    submission: {
      id: string;
      status: string;
      gradingStatus: string;
      marksScored: number | null;
      maxMarks: number | null;
      submittedAt: string | null;
    } | null;
  }>;
};

export function AdminReviewStudentsScreen() {
  const { worksheetId = '' } = useParams();
  const query = useQuery({
    queryKey: ['admin-review-students', worksheetId],
    queryFn: () => get<StudentsResponse>(`/admin/review/worksheets/${worksheetId}/students`),
    enabled: Boolean(worksheetId),
    refetchInterval: (q) => {
      const items = q.state.data?.items ?? [];
      const busy = items.some(
        (row) =>
          row.submission?.gradingStatus === 'QUEUED' ||
          row.submission?.gradingStatus === 'PROCESSING',
      );
      return busy ? 4000 : false;
    },
  });

  const ws = query.data?.worksheet;

  return (
    <ReviewShell
      crumbs={[
        { label: 'Pilot review', to: '/app/admin/review' },
        ws
          ? {
              label: ws.classRoom.teacher?.name ?? 'Teacher to be assigned',
              to: ws.classRoom.teacher?.id
                ? `/app/admin/review/teachers/${ws.classRoom.teacher.id}/classes`
                : undefined,
            }
          : { label: 'Teacher' },
        ws
          ? { label: ws.classRoom.name, to: `/app/admin/review/classes/${ws.classRoom.id}/worksheets` }
          : { label: 'Class' },
        ws
          ? { label: ws.title, to: `/app/admin/review/worksheets/${ws.id}` }
          : { label: 'Worksheet' },
        { label: 'Students' },
      ]}
      title={`Students — ${ws?.title ?? 'Worksheet'}`}
    >
      {query.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {query.error ? <p className="admin-review__muted">Failed to load students.</p> : null}
      {!ws?.assignmentId && query.data ? (
        <p className="admin-review__muted">Worksheet not published — no assignment submissions yet.</p>
      ) : null}
      {query.data ? (
        <ReviewTable headers={['Student', 'Email', 'Status', 'Score', 'Submitted']}>
          {query.data.items.map((row) => (
            <tr key={row.student.id}>
              <td>
                {row.notSubmitted || !row.submission ? (
                  row.student.name ?? '—'
                ) : (
                  <Link to={`/app/admin/review/submissions/${row.submission.id}`}>
                    {row.student.name ?? '—'}
                  </Link>
                )}
              </td>
              <td>{row.student.email}</td>
              <td>
                {row.notSubmitted ? (
                  <span className="admin-review__chip admin-review__chip--warn">not submitted</span>
                ) : (
                  <span className="admin-review__chip">
                    {row.submission?.gradingStatus ?? row.submission?.status}
                  </span>
                )}
              </td>
              <td>
                {row.submission?.marksScored != null && row.submission.maxMarks != null
                  ? `${row.submission.marksScored} / ${row.submission.maxMarks}`
                  : '—'}
              </td>
              <td>
                {row.submission?.submittedAt
                  ? new Date(row.submission.submittedAt).toLocaleString()
                  : '—'}
              </td>
            </tr>
          ))}
          {!query.data.items.length ? (
            <tr>
              <td colSpan={5} className="admin-review__muted">No students enrolled.</td>
            </tr>
          ) : null}
        </ReviewTable>
      ) : null}
    </ReviewShell>
  );
}
