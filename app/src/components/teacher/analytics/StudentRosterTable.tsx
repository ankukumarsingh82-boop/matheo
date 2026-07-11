import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import type { StudentRosterRow, StudentStatus } from '../../../lib/queries';
import TeacherScrollFrame from '../TeacherScrollFrame';
import StudentStatusBadge, { formatPct, formatRelativeDate, trendLabel } from './StudentStatusBadge';

type SortKey = 'name' | 'status' | 'assignment' | 'mastery' | 'lastActive';
type FilterStatus = 'ALL' | StudentStatus;

const STATUS_ORDER: Record<StudentStatus, number> = {
  AT_RISK: 0,
  NEEDS_SUPPORT: 1,
  ON_TRACK: 2,
  EXCELLING: 3,
};

const FILTER_OPTIONS: Array<{ id: FilterStatus; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'AT_RISK', label: 'Needs attention' },
  { id: 'NEEDS_SUPPORT', label: 'Watch' },
  { id: 'ON_TRACK', label: 'On track' },
  { id: 'EXCELLING', label: 'Excelling' },
];

export default function StudentRosterTable({
  classId,
  rows,
}: {
  classId: string;
  rows: StudentRosterRow[];
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterStatus>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('status');
  const [sortAsc, setSortAsc] = useState(true);

  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    let list = rows.filter((row) =>
      `${row.name} ${row.email}`.toLowerCase().includes(needle),
    );
    if (filter !== 'ALL') {
      list = list.filter((row) => row.summary.studentStatus === filter);
    }

    list = [...list].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'name':
          cmp = a.name.localeCompare(b.name);
          break;
        case 'status':
          cmp = STATUS_ORDER[a.summary.studentStatus] - STATUS_ORDER[b.summary.studentStatus];
          break;
        case 'assignment':
          cmp = (a.summary.assignmentAveragePct ?? -1) - (b.summary.assignmentAveragePct ?? -1);
          break;
        case 'mastery':
          cmp = (a.summary.overallMasteryPct ?? -1) - (b.summary.overallMasteryPct ?? -1);
          break;
        case 'lastActive':
          cmp =
            new Date(a.summary.lastActiveAt ?? 0).getTime() -
            new Date(b.summary.lastActiveAt ?? 0).getTime();
          break;
      }
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }, [filter, query, rows, sortAsc, sortKey]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((value) => !value);
      return;
    }
    setSortKey(key);
    setSortAsc(key === 'name');
  };

  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>Students</h2>
          <p className="teacher-muted">Sort and filter to find who needs support.</p>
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
        {FILTER_OPTIONS.map((option) => (
          <button
            className={`teacher-filter-chip${filter === option.id ? ' active' : ''}`}
            key={option.id}
            onClick={() => setFilter(option.id)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>

      {filtered.length ? (
        <TeacherScrollFrame auto={filtered.length <= 8} scrollbars="both" tone="table">
          <table className="teacher-table teacher-roster-table">
            <thead>
              <tr>
                <th><button className="teacher-table-sort" onClick={() => toggleSort('name')} type="button">Student</button></th>
                <th><button className="teacher-table-sort" onClick={() => toggleSort('status')} type="button">Status</button></th>
                <th><button className="teacher-table-sort" onClick={() => toggleSort('assignment')} type="button">Assignment avg</button></th>
                <th><button className="teacher-table-sort" onClick={() => toggleSort('mastery')} type="button">Mastery</button></th>
                <th>Trend</th>
                <th><button className="teacher-table-sort" onClick={() => toggleSort('lastActive')} type="button">Last active</button></th>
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
        <div className="teacher-empty">No students match this filter.</div>
      )}
    </section>
  );
}
