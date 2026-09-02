import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../../lib/api';
import { LoginAsTeacherButton } from './LoginAsTeacherButton';
import { ReviewShell, ReviewTable } from './ReviewShell';

type TeacherRow = {
  id: string;
  name: string | null;
  email: string;
  role?: string;
  classCount: number;
  tenants: Array<{ id: string; name: string; code: string }>;
};

export function AdminReviewTeachersScreen() {
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: ['admin-review-teachers'],
    queryFn: () => get<{ items: TeacherRow[] }>('/admin/review/teachers'),
  });

  const teachers = useMemo(() => {
    const items = query.data?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((teacher) => {
      const name = (teacher.name ?? '').toLowerCase();
      return name.includes(q) || teacher.email.toLowerCase().includes(q);
    });
  }, [query.data?.items, search]);

  return (
    <ReviewShell crumbs={[{ label: 'Pilot review' }]} title="Teachers">
      <div className="admin-review__toolbar">
        <input
          className="admin-review__search"
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name or email"
          type="search"
          value={search}
        />
      </div>
      {query.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {query.error ? <p className="admin-review__muted">Failed to load teachers.</p> : null}
      {query.data ? (
        <ReviewTable headers={['Name', 'Email', 'Classes', 'Tenants', '']}>
          {teachers.map((teacher) => (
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
              <td>
                {teacher.role === 'TEACHER' ? (
                  <LoginAsTeacherButton
                    teacherId={teacher.id}
                    teacherName={teacher.name ?? teacher.email}
                  />
                ) : null}
              </td>
            </tr>
          ))}
          {!teachers.length ? (
            <tr>
              <td colSpan={5} className="admin-review__muted">
                {search.trim() ? 'No teachers match that search.' : 'No teachers found.'}
              </td>
            </tr>
          ) : null}
        </ReviewTable>
      ) : null}
    </ReviewShell>
  );
}
