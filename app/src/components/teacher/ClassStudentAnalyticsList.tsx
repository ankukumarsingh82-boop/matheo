import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchClassStudents } from '../../lib/queries';
import TeacherErrorState from './TeacherErrorState';
import TeacherScrollFrame from './TeacherScrollFrame';

export default function ClassStudentAnalyticsList({ classId }: { classId: string }) {
  const [query, setQuery] = useState('');
  const students = useQuery({
    queryKey: ['class-students', classId],
    queryFn: () => fetchClassStudents(classId),
  });

  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    return (students.data ?? []).filter((student) =>
      `${student.name} ${student.email ?? ''}`.toLowerCase().includes(needle),
    );
  }, [query, students.data]);

  if (students.error) {
    return (
      <TeacherErrorState
        error={students.error}
        title="Student list could not load"
        action={{ label: 'Try again', onClick: () => void students.refetch() }}
      />
    );
  }

  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>Students</h2>
        </div>
        <label className="teacher-toolbar-search">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search students" />
        </label>
      </div>

      {students.isLoading ? (
        <div className="teacher-empty">Loading students…</div>
      ) : filtered.length ? (
        <TeacherScrollFrame auto={filtered.length <= 8} scrollbars="both" tone="table">
          <table className="teacher-table teacher-roster-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Analytics</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((student) => (
                <tr key={student.id}>
                  <td className="teacher-table__cell">
                    <div className="teacher-table__title teacher-truncate">{student.name}</div>
                  </td>
                  <td className="teacher-table__cell">
                    <div className="teacher-table__meta teacher-truncate">{student.email}</div>
                  </td>
                  <td>
                    <Link className="teacher-action-chip" to={`/app/teacher/classes/${classId}/students/${student.id}`}>
                      View analytics
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TeacherScrollFrame>
      ) : (
        <div className="teacher-empty">No enrolled students found.</div>
      )}
    </section>
  );
}
