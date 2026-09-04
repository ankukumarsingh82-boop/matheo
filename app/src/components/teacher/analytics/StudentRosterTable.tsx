import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import type { StudentRosterRow } from '../../../lib/queries';
import TeacherScrollFrame from '../TeacherScrollFrame';
import StudentStatusBadge, { formatPct, formatRelativeDate, trendLabel } from './StudentStatusBadge';

export default function StudentRosterTable({
  classId,
  rows,
}: {
  classId: string;
  rows: StudentRosterRow[];
}) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const needle = query.toLowerCase().trim();
    if (!needle) return rows;
    return rows.filter((row) =>
      `${row.name} ${row.email ?? ''}`.toLowerCase().includes(needle),
    );
  }, [query, rows]);

  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>Students</h2>
          <p className="teacher-muted">Search to find a student.</p>
        </div>
        <label className="teacher-toolbar-search">
          <Search size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search students"
          />
        </label>
      </div>

      <div className="teacher-filter-chips">
        <button className="teacher-filter-chip active" type="button">
          All
        </button>
      </div>

      {filtered.length ? (
        <TeacherScrollFrame auto={filtered.length <= 8} scrollbars="both" tone="table">
          <table className="teacher-table teacher-roster-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Status</th>
                <th>Assignment avg</th>
                <th>Mastery</th>
                <th>Trend</th>
                <th>Last active</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.id}>
                  <td className="teacher-table__cell">
                    <div className="teacher-table__title teacher-truncate">{row.name}</div>
                    <div className="teacher-table__meta teacher-truncate">{row.email}</div>
                  </td>
                  <td><StudentStatusBadge status={row.summary.studentStatus} /></td>
                  <td>{formatPct(row.summary.assignmentAveragePct)}</td>
                  <td>{formatPct(row.summary.overallMasteryPct)}</td>
                  <td className="teacher-muted">{trendLabel(row.summary.trend)}</td>
                  <td className="teacher-muted">{formatRelativeDate(row.summary.lastActiveAt)}</td>
                  <td>
                    <Link className="teacher-action-chip" to={`/app/teacher/classes/${classId}/students/${row.id}`}>
                      View analytics
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TeacherScrollFrame>
      ) : (
        <div className="teacher-empty">No students match this search.</div>
      )}
    </section>
  );
}
