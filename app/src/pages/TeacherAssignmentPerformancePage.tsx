import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchAssignmentSubmissions, fetchClassAssignments, fetchTeacherClass } from '../lib/queries';
import { deriveClassIdentity } from '../lib/teacherClassroom';

function formatSubmissionStatus(status: string): string {
  switch (status) {
    case 'NOT_STARTED':
      return 'Not started';
    case 'SUBMITTED':
      return 'Submitted';
    case 'GRADED':
      return 'Graded';
    case 'RETURNED':
      return 'Returned';
    default:
      return status.replaceAll('_', ' ').toLowerCase();
  }
}

export default function TeacherAssignmentPerformancePage() {
  const { classId = '', assignmentId = '' } = useParams();
  const classRoom = useQuery({
    queryKey: ['teacher-class', classId],
    queryFn: () => fetchTeacherClass(classId),
    enabled: !!classId,
  });
  const assignments = useQuery({
    queryKey: ['class-assignments', classId],
    queryFn: () => fetchClassAssignments(classId),
    enabled: !!classId,
  });
  const submissions = useQuery({
    queryKey: ['assignment-submissions', classId, assignmentId],
    queryFn: () => fetchAssignmentSubmissions(classId, assignmentId),
    enabled: !!classId && !!assignmentId,
  });

  const assignment = assignments.data?.find((item) => item.id === assignmentId);
  const identity = classRoom.data ? deriveClassIdentity(classRoom.data) : null;
  const rows = submissions.data ?? [];
  const submitted = rows.filter((item) => item.status !== 'NOT_STARTED');
  const scored = submitted.filter((item) => item.marksScored !== null && item.maxMarks);
  const average = scored.length
    ? Math.round(scored.reduce((sum, item) => sum + (((item.marksScored ?? 0) / (item.maxMarks ?? 1)) * 100), 0) / scored.length)
    : null;

  if (classRoom.error || assignments.error || submissions.error) {
    const error = classRoom.error ?? assignments.error ?? submissions.error;
    return (
      <TeacherShell backLabel="Back to class" backTo={`/app/teacher/classes/${classId}`} title="Class performance">
        <TeacherErrorState error={error} title="Class performance could not load" />
      </TeacherShell>
    );
  }

  return (
    <TeacherShell
      backLabel="Back to class"
      backTo={`/app/teacher/classes/${classId}`}
      title={identity?.className ?? 'Class performance'}
    >
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>{assignment?.title ?? 'Class performance'}</h1>
            <p className="teacher-muted">Read-only results for this published worksheet.</p>
          </div>
          <div className="teacher-action-group">
            <Link className="teacher-button" to={`/app/teacher/classes/${classId}/assignments/${assignmentId}/grading`}>
              Open grading hub
            </Link>
            <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}`}>
              Back to class hub
            </Link>
          </div>
        </div>

        <div className="teacher-summary-grid">
          <div className="teacher-summary-card">
            <div className="teacher-summary-card__label">Submitted</div>
            <div className="teacher-summary-card__value">{submitted.length} / {rows.length}</div>
          </div>
          <div className="teacher-summary-card">
            <div className="teacher-summary-card__label">Class average</div>
            <div className="teacher-summary-card__value">{average !== null ? `${average}%` : '—'}</div>
          </div>
          <div className="teacher-summary-card">
            <div className="teacher-summary-card__label">Status</div>
            <div className="teacher-summary-card__value">{assignment?.status ?? '—'}</div>
          </div>
        </div>

        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Student results</h2>
            </div>
          </div>

          {submissions.isLoading ? (
            <div className="teacher-empty">Loading submissions…</div>
          ) : rows.length ? (
            <div className="teacher-table-wrap">
              <table className="teacher-table teacher-roster-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Email</th>
                    <th>Status</th>
                    <th>Score</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="teacher-table__cell">
                        <div className="teacher-table__title teacher-truncate">{row.student.name}</div>
                      </td>
                      <td className="teacher-table__cell">
                        <div className="teacher-table__meta teacher-truncate">{row.student.email}</div>
                      </td>
                      <td>
                        <span className={`teacher-status-pill ${row.status === 'GRADED' || row.status === 'SUBMITTED' ? 'success' : 'muted'}`}>
                          {formatSubmissionStatus(row.status)}
                        </span>
                      </td>
                      <td>
                        {row.marksScored !== null && row.maxMarks
                          ? `${row.marksScored} / ${row.maxMarks}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="teacher-empty">No submissions yet.</div>
          )}
        </section>
      </div>
    </TeacherShell>
  );
}
