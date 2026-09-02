import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../../lib/api';
import { LoginAsTeacherButton } from './LoginAsTeacherButton';
import { ReviewShell, ReviewTable } from './ReviewShell';

type ClassesResponse = {
  teacher: { id: string; name: string | null; email: string; role?: string };
  items: Array<{
    id: string;
    name: string;
    gradeLevel: string | null;
    subject: string;
    worksheetCount: number;
    studentCount: number;
    tenant: { id: string; name: string; code: string } | null;
  }>;
};

export function AdminReviewClassesScreen() {
  const { teacherId = '' } = useParams();
  const query = useQuery({
    queryKey: ['admin-review-classes', teacherId],
    queryFn: () => get<ClassesResponse>(`/admin/review/teachers/${teacherId}/classes`),
    enabled: Boolean(teacherId),
  });

  const teacherLabel = query.data?.teacher.name ?? query.data?.teacher.email ?? teacherId;

  return (
    <ReviewShell
      crumbs={[
        { label: 'Pilot review', to: '/app/admin/review' },
        { label: teacherLabel },
      ]}
      title={`Classes — ${teacherLabel}`}
    >
      {query.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {query.error ? <p className="admin-review__muted">Failed to load classes.</p> : null}
      {teacherId && query.data?.teacher.role === 'TEACHER' ? (
        <div className="admin-review__toolbar">
          <LoginAsTeacherButton teacherId={teacherId} teacherName={teacherLabel} />
        </div>
      ) : null}
      {query.data ? (
        <ReviewTable headers={['Class', 'Grade', 'Worksheets', 'Students', 'Tenant']}>
          {query.data.items.map((row) => (
            <tr key={row.id}>
              <td>
                <Link to={`/app/admin/review/classes/${row.id}/worksheets`}>{row.name}</Link>
              </td>
              <td>{row.gradeLevel ?? '—'}</td>
              <td>{row.worksheetCount}</td>
              <td>{row.studentCount}</td>
              <td>{row.tenant?.code ?? <span className="admin-review__muted">—</span>}</td>
            </tr>
          ))}
          {!query.data.items.length ? (
            <tr>
              <td colSpan={5} className="admin-review__muted">No classes.</td>
            </tr>
          ) : null}
        </ReviewTable>
      ) : null}
    </ReviewShell>
  );
}
