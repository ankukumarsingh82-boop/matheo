import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../../lib/api';
import { ReviewShell, ReviewTable } from './ReviewShell';

type WorksheetsResponse = {
  classRoom: {
    id: string;
    name: string;
    teacher: { id: string; name: string | null; email: string } | null;
  };
  items: Array<{
    id: string;
    title: string;
    sourceKind: string;
    status: string;
    mode: string | null;
    questionCount: number;
    hasUpload: boolean;
    publishedAt: string | null;
    assignment: { id: string; status: string } | null;
  }>;
};

export function AdminReviewWorksheetsScreen() {
  const { classId = '' } = useParams();
  const query = useQuery({
    queryKey: ['admin-review-worksheets', classId],
    queryFn: () => get<WorksheetsResponse>(`/admin/review/classes/${classId}/worksheets`),
    enabled: Boolean(classId),
  });

  const className = query.data?.classRoom.name ?? classId;
  const teacherId = query.data?.classRoom.teacher?.id;

  return (
    <ReviewShell
      crumbs={[
        { label: 'Pilot review', to: '/app/admin/review' },
        teacherId
          ? { label: query.data?.classRoom.teacher?.name ?? 'Teacher to be assigned', to: `/app/admin/review/teachers/${teacherId}/classes` }
          : { label: 'Teacher' },
        { label: className },
      ]}
      title={`Worksheets — ${className}`}
    >
      {query.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {query.error ? <p className="admin-review__muted">Failed to load worksheets.</p> : null}
      {query.data ? (
        <ReviewTable headers={['Title', 'Mode', 'Status', 'Questions', 'Published', 'Assignment']}>
          {query.data.items.map((row) => (
            <tr key={row.id}>
              <td>
                <Link to={`/app/admin/review/worksheets/${row.id}`}>{row.title}</Link>
                {' · '}
                <Link to={`/app/admin/review/worksheets/${row.id}/students`}>students</Link>
              </td>
              <td>{row.mode ?? row.sourceKind}</td>
              <td>{row.status}</td>
              <td>{row.questionCount}</td>
              <td>{row.publishedAt ? new Date(row.publishedAt).toLocaleString() : '—'}</td>
              <td>{row.assignment?.status ?? <span className="admin-review__muted">none</span>}</td>
            </tr>
          ))}
          {!query.data.items.length ? (
            <tr>
              <td colSpan={6} className="admin-review__muted">No worksheets.</td>
            </tr>
          ) : null}
        </ReviewTable>
      ) : null}
    </ReviewShell>
  );
}
