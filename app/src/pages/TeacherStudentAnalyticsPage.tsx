import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import ErrorPatternProfile from '../components/teacher/ErrorPatternProfile';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import StudentAnalyticsDrawer from '../components/teacher/StudentAnalyticsDrawer';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchTeacherStudentAnalytics } from '../lib/queries';

export default function TeacherStudentAnalyticsPage() {
  const { classId = '', studentId = '' } = useParams();
  const analytics = useQuery({
    queryKey: ['teacher-student-analytics', classId, studentId],
    queryFn: () => fetchTeacherStudentAnalytics(classId, studentId),
    enabled: !!classId && !!studentId,
  });
  const data = analytics.data;

  if (analytics.error) {
    return (
      <TeacherShell classId={classId} section="students">
        <TeacherErrorState error={analytics.error} title="Student analytics could not load" action={{ label: 'Try again', onClick: () => void analytics.refetch() }} />
      </TeacherShell>
    );
  }

  return (
    <TeacherShell classId={classId} section="students">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>{data?.student.name ?? 'Student Analytics'}</h1>
            <p className="teacher-muted teacher-text-break">{data?.student.email ?? 'Loading student profile'}</p>
          </div>
          {classId ? <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}?tab=students`}>Back to class</Link> : null}
        </div>
        {!data ? <div className="teacher-empty teacher-panel">Loading analytics...</div> : (
          <div className="teacher-stack">
            <div className="teacher-metric-grid">
              <div className="teacher-metric-card tone-warning"><div className="teacher-metric-card__label">Very weak concepts</div><div className="teacher-metric-card__value">{data.veryWeakConcepts.length}</div></div>
              <div className="teacher-metric-card tone-neutral"><div className="teacher-metric-card__label">Weak concepts</div><div className="teacher-metric-card__value">{data.weakConcepts.length}</div></div>
              <div className="teacher-metric-card tone-primary"><div className="teacher-metric-card__label">Assignment history</div><div className="teacher-metric-card__value">{data.assignments.length}</div></div>
              <div className="teacher-metric-card tone-success"><div className="teacher-metric-card__label">Attempts logged</div><div className="teacher-metric-card__value">{data.masteryAttempts.length}</div></div>
              <div className="teacher-metric-card tone-warning"><div className="teacher-metric-card__label">Error patterns</div><div className="teacher-metric-card__value">{data.errorPatternProfile.length}</div></div>
            </div>

            <div className="teacher-command-grid">
              <section className="teacher-stack">
                <StudentAnalyticsDrawer analytics={data} />

                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Assignment history</h2>
                      <p className="teacher-muted">Marks, submission status, and any answer copies attached to the work.</p>
                    </div>
                  </div>
                  {data.assignments.length ? (
                    <div className="teacher-stack">
                      {data.assignments.map((assignment) => (
                        <article className="teacher-feed-card" key={assignment.assignmentId}>
                          <div className="teacher-feed-card__head">
                            <div className="teacher-stack" style={{ gap: 4 }}>
                              <strong>{assignment.title}</strong>
                              <div className="teacher-inline-summary">
                                <span>{assignment.status}</span>
                                <span>{assignment.submittedAt ? `Submitted ${new Date(assignment.submittedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'Not submitted'}</span>
                              </div>
                            </div>
                            <span className={`teacher-status-pill ${assignment.status === 'SUBMITTED' || assignment.status === 'GRADED' ? 'success' : 'muted'}`}>
                              {assignment.marksScored ?? '—'} / {assignment.maxMarks ?? '—'}
                            </span>
                          </div>
                          {assignment.answerCopies.length ? (
                            <div className="teacher-attachment-list">
                              {assignment.answerCopies.map((copy) => (
                                <div className="teacher-attachment" key={copy.id}>
                                  <div className="teacher-stack" style={{ gap: 2 }}>
                                    <strong>{copy.fileName ?? copy.kind}</strong>
                                    <div className="teacher-muted teacher-text-break">{copy.ocrText ?? copy.textContent ?? 'Answer copy attached'}</div>
                                  </div>
                                  {copy.fileUrl ? <a className="teacher-link-inline" href={copy.fileUrl} target="_blank" rel="noreferrer">Open</a> : null}
                                </div>
                              ))}
                            </div>
                          ) : <div className="teacher-muted">No answer copy attached.</div>}
                        </article>
                      ))}
                    </div>
                  ) : <div className="teacher-empty">No assignment history is available for this student yet.</div>}
                </section>

                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Recent attempts</h2>
                      <p className="teacher-muted">The most recent mastery or practice attempts tied to this student.</p>
                    </div>
                  </div>
                  {data.masteryAttempts.length ? (
                    <div className="teacher-table-wrap">
                      <table className="teacher-table">
                        <thead><tr><th>Problem</th><th>Result</th><th>Duration</th><th>Error pattern</th></tr></thead>
                        <tbody>
                          {data.masteryAttempts.slice(0, 20).map((attempt) => (
                            <tr key={attempt.attemptId}>
                              <td className="teacher-text-break">{attempt.source}</td>
                              <td>{attempt.isCorrect ? 'Correct' : 'Needs review'}</td>
                              <td>{attempt.durationSec}s</td>
                              <td className="teacher-text-break">{attempt.errorCodes.join(', ') || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <div className="teacher-empty">No attempt history is available yet.</div>}
                </section>
              </section>

              <aside className="teacher-stack">
                <ConceptPanel title="Very weak concepts" rows={data.veryWeakConcepts} />
                <ConceptPanel title="Weak concepts" rows={data.weakConcepts} />
                <section className="teacher-panel teacher-stack">
                  <h2>Error pattern profile</h2>
                  <ErrorPatternProfile patterns={data.errorPatternProfile} />
                </section>
              </aside>
            </div>
          </div>
        )}
      </div>
    </TeacherShell>
  );
}

function ConceptPanel({ title, rows }: { title: string; rows: Array<{ conceptId: string; name: string; masteryScore: number; trend: string; evidenceCount: number }> }) {
  return (
    <section className="teacher-panel teacher-stack">
      <h2>{title}</h2>
      {rows.length ? rows.map((row) => (
        <div className="teacher-feed-item" key={row.conceptId}>
          <div className="teacher-feed-item__icon warning">{Math.round(row.masteryScore)}%</div>
          <div className="teacher-stack" style={{ gap: 4 }}>
            <strong>{row.name}</strong>
            <div className="teacher-muted">{row.trend} · {row.evidenceCount} evidence points</div>
          </div>
        </div>
      )) : <div className="teacher-empty">No concepts are in this band right now.</div>}
    </section>
  );
}
