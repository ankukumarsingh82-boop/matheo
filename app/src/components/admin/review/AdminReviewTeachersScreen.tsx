import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../../lib/api';
import { ReviewShell, ReviewTable } from './ReviewShell';

type TeacherRow = {
  id: string;
  name: string | null;
  email: string;
  classCount: number;
  tenants: Array<{ id: string; name: string; code: string }>;
};

export function AdminReviewTeachersScreen() {
  const query = useQuery({
    queryKey: ['admin-review-teachers'],
    queryFn: () => get<{ items: TeacherRow[] }>('/admin/review/teachers'),
  });

  return (
    <ReviewShell crumbs={[{ label: 'Pilot review' }]} title="Teachers">
      {query.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {query.error ? <p className="admin-review__muted">Failed to load teachers.</p> : null}
      {query.data ? (
        <ReviewTable headers={['Name', 'Email', 'Classes', 'Tenants']}>
          {query.data.items.map((teacher) => (
            <tr key={teacher.id}>
              <td>
                <Link to={`/app/admin/review/teachers/${teacher.id}/classes`}>
                  {teacher.name ?? '—'}
                </Link>
              </td>
              <td>{teacher.email}</td>
              <td>{teacher.classCount}</td>
              <td>
                {teacher.tenants.length
                  ? teacher.tenants.map((t) => t.code).join(', ')
                  : <span className="admin-review__muted">solo</span>}
              </td>
            </tr>
          ))}
          {!query.data.items.length ? (
            <tr>
              <td colSpan={4} className="admin-review__muted">No teachers found.</td>
            </tr>
          ) : null}
        </ReviewTable>
      ) : null}
    </ReviewShell>
  );
}
