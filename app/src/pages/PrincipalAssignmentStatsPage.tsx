import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import PrincipalShell from '../components/principal/PrincipalShell';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { fetchPrincipalAssignmentStats } from '../lib/queries';

function formatPct(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return '—';
  return `${Math.round(value)}%`;
}

function formatMarks(marks: number | null | undefined, max: number | null | undefined) {
  if (marks == null) return '—';
  return max != null ? `${marks} / ${max}` : String(marks);
}

export default function PrincipalAssignmentStatsPage() {
  const { assignmentId = '' } = useParams();
  const stats = useQuery({
    queryKey: ['principal-assignment-stats', assignmentId],
    queryFn: () => fetchPrincipalAssignmentStats(assignmentId),
    enabled: Boolean(assignmentId),
  });
  const data = stats.data;
  const submittedPct = data && data.totalStudents
    ? Math.round((data.submittedCount / data.totalStudents) * 100)
    : 0;
  const waiting = data ? Math.max(0, data.totalStudents - data.submittedCount) : 0;
  const graded = (data?.ranking ?? []).filter((row) => row.rank != null);
  const pending = (data?.ranking ?? []).filter((row) => row.rank == null);

  return (
    <PrincipalShell title="How the class did">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>{data?.title ?? 'Assignment'}</h1>
            <p className="teacher-muted">{data?.className ?? 'Class results'}</p>
          </div>
        </div>
        {stats.error ? (
          <TeacherErrorState error={stats.error} title="Results could not load" action={{ label: 'Try again', onClick: () => void stats.refetch() }} />
        ) : null}

        {data ? (
          <>
            <section className="teacher-panel teacher-stack">
              <h2>Who has sent it back</h2>
              <div className="principal-progress" aria-hidden="true">
                <span style={{ width: `${submittedPct}%` }} />
              </div>
              <div className="teacher-muted">
                {data.submittedCount} of {data.totalStudents} submitted
                {waiting ? ` · Waiting on ${waiting} student${waiting === 1 ? '' : 's'}` : ''}
              </div>
            </section>

            <section className="principal-stat-grid">
              <article className="principal-stat-card">
                <strong>{formatPct(data.average?.pct ?? null)}</strong>
                <span className="teacher-muted">Average</span>
                <div className="teacher-muted">{formatMarks(data.average?.marks ?? null, data.totalMarks)}</div>
              </article>
              <article className="principal-stat-card">
                <strong>{formatPct(data.max?.pct ?? null)}</strong>
                <span className="teacher-muted">Highest</span>
                <div className="teacher-muted">{formatMarks(data.max?.marks ?? null, data.totalMarks)}</div>
              </article>
              <article className="principal-stat-card">
                <strong>{formatPct(data.min?.pct ?? null)}</strong>
                <span className="teacher-muted">Lowest</span>
                <div className="teacher-muted">{formatMarks(data.min?.marks ?? null, data.totalMarks)}</div>
              </article>
            </section>

            <section className="teacher-stack">
              <h2>Ranking</h2>
              <div className="principal-rank-list">
                {graded.map((row) => (
                  <div
                    className={`principal-rank-item${row.rank === 1 ? ' is-gold' : row.rank === 2 ? ' is-silver' : row.rank === 3 ? ' is-bronze' : ''}`}
                    key={row.studentId}
                  >
                    <strong>{row.rank === 1 ? '1st' : row.rank === 2 ? '2nd' : row.rank === 3 ? '3rd' : row.rank}</strong>
                    <span>{row.name}</span>
                    <span>{formatPct(row.pct)} · {formatMarks(row.marksScored, row.maxMarks)}</span>
                  </div>
                ))}
              </div>
            </section>

            {pending.length ? (
              <section className="teacher-stack">
                <h2>Still in progress</h2>
                <div className="principal-rank-list">
                  {pending.map((row) => (
                    <div className="principal-rank-item is-muted" key={row.studentId}>
                      <span>—</span>
                      <span>{row.name}</span>
                      <span>{row.status}</span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </PrincipalShell>
  );
}
