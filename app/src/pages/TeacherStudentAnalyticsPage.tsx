import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Progress } from '@/components/ui/progress';
import TeacherGradingOverview from '../components/grading/TeacherGradingOverview';
import ErrorPatternProfile from '../components/teacher/ErrorPatternProfile';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherScrollFrame from '../components/teacher/TeacherScrollFrame';
import StudentAnalyticsDrawer from '../components/teacher/StudentAnalyticsDrawer';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchTeacherStudentAnalytics } from '../lib/queries';
import { openFileUrl } from '../lib/utils';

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
      <TeacherShell backLabel="Back to students" backTo={`/app/teacher/classes/${classId}/students`} title="Student analytics">
        <TeacherErrorState error={analytics.error} title="Student analytics could not load" action={{ label: 'Try again', onClick: () => void analytics.refetch() }} />
      </TeacherShell>
    );
  }

  return (
    <TeacherShell backLabel="Back to students" backTo={`/app/teacher/classes/${classId}/students`} title={data?.student.name ?? 'Student analytics'}>
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>{data?.student.name ?? 'Student Analytics'}</h1>
            <p className="teacher-muted teacher-truncate">{data?.student.email ?? 'Loading student profile'}</p>
          </div>
          {classId ? <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}/students`}>Back to students</Link> : null}
        </div>
        {!data ? <div className="teacher-empty teacher-panel">Loading analytics...</div> : (
          <div className="teacher-stack">
            <div className="teacher-ring-grid">
              <RingMetric label="Very weak" tone="warning" value={data.veryWeakConcepts.length} max={Math.max(data.veryWeakConcepts.length + data.weakConcepts.length, 1)} />
              <RingMetric label="Weak" tone="neutral" value={data.weakConcepts.length} max={Math.max(data.veryWeakConcepts.length + data.weakConcepts.length, 1)} />
              <RingMetric label="Assignments" tone="primary" value={data.assignments.length} max={Math.max(data.assignments.length, 1)} />
              <RingMetric label="Attempts" tone="success" value={data.masteryAttempts.length} max={Math.max(data.masteryAttempts.length, 1)} />
            </div>

            <div className="teacher-command-grid">
              <section className="teacher-stack">
                <StudentAnalyticsDrawer analytics={data} />

                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Assignment history</h2>
                    </div>
                  </div>
                  {data.assignments.length ? (
                    <TeacherScrollFrame auto={data.assignments.length <= 4} tone="list">
                      <div className="teacher-analytics-list">
                        {data.assignments.map((assignment) => (
                          <article className="teacher-analytics-row" key={assignment.assignmentId}>
                            <div className="teacher-analytics-row__top">
                              <div className="teacher-stack" style={{ gap: 4 }}>
                                <strong className="teacher-truncate">{assignment.title}</strong>
                                <div className="teacher-inline-summary">
                                  <span className={`teacher-status-pill ${assignment.status === 'SUBMITTED' || assignment.status === 'GRADED' ? 'success' : 'muted'}`}>{assignment.status}</span>
                                  <span>{assignment.submittedAt ? `Submitted ${new Date(assignment.submittedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'Not submitted'}</span>
                                  {assignment.gradingStatus ? (
                                    <span className="teacher-status-pill muted">{assignment.gradingStatus}</span>
                                  ) : null}
                                </div>
                              </div>
                              <span className="teacher-status-pill muted">{assignment.marksScored ?? '—'} / {assignment.maxMarks ?? '—'}</span>
                            </div>

                            {assignment.gradingSummary ? (
                              <TeacherGradingOverview compact summary={assignment.gradingSummary} />
                            ) : assignment.gradingStatus === 'COMPLETED' ? (
                              <p className="teacher-muted">Grading complete — open grading hub for full detail.</p>
                            ) : assignment.gradingStatus === 'QUEUED' || assignment.gradingStatus === 'PROCESSING' ? (
                              <p className="teacher-muted">AI grading in progress…</p>
                            ) : null}

                            <div className="teacher-analytics-row__actions">
                              {classId && assignment.hasFullReport ? (
                                <Link
                                  className="teacher-button secondary"
                                  to={`/app/teacher/classes/${classId}/assignments/${assignment.assignmentId}/grading`}
                                >
                                  Open grading hub
                                </Link>
                              ) : null}
                            </div>

                            {assignment.answerCopies.length ? (
                              <div className="teacher-attachment-list">
                                {assignment.answerCopies.map((copy) => (
                                  <div className="teacher-attachment" key={copy.id}>
                                    <div className="teacher-stack" style={{ gap: 2 }}>
                                      <strong className="teacher-truncate">{copy.fileName ?? copy.kind}</strong>
                                      <span className="teacher-muted">Submitted answer sheet</span>
                                    </div>
                                    {copy.fileUrl ? (
                                      <button
                                        className="teacher-action-chip"
                                        onClick={() => void openFileUrl(copy.fileUrl, {
                                          filename: copy.fileName ?? 'submission',
                                        })}
                                        type="button"
                                      >
                                        Open
                                      </button>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            ) : <div className="teacher-muted">No answer copy attached.</div>}
                          </article>
                        ))}
                      </div>
                    </TeacherScrollFrame>
                  ) : <div className="teacher-empty">No assignment history is available for this student yet.</div>}
                </section>

                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Recent attempts</h2>
                    </div>
                  </div>
                  {data.masteryAttempts.length ? (
                    <TeacherScrollFrame auto={data.masteryAttempts.length <= 6} scrollbars="both" tone="table">
                      <table className="teacher-table teacher-submission-table">
                        <thead><tr><th>Problem</th><th>Result</th><th>Duration</th><th>Error pattern</th></tr></thead>
                        <tbody>
                          {data.masteryAttempts.slice(0, 20).map((attempt) => (
                            <tr key={attempt.attemptId}>
                              <td className="teacher-table__cell"><div className="teacher-table__title teacher-wrap">{attempt.source}</div></td>
                              <td><span className={`teacher-status-pill ${attempt.isCorrect ? 'success' : 'warning'}`}>{attempt.isCorrect ? 'Correct' : 'Review'}</span></td>
                              <td>{attempt.durationSec}s</td>
                              <td className="teacher-table__cell"><div className="teacher-table__meta teacher-wrap">{attempt.errorCodes.join(', ') || '—'}</div></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TeacherScrollFrame>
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
      {rows.length ? (
        <div className="teacher-mini-bars">
          {rows.map((row) => (
            <div className="teacher-mini-bar" key={row.conceptId}>
              <div className="teacher-mini-bar__head">
                <span className="teacher-mini-bar__label teacher-truncate">{row.name}</span>
                <span className="teacher-mini-bar__value">{Math.round(row.masteryScore)}%</span>
              </div>
              <Progress value={Math.round(row.masteryScore)} />
              <div className="teacher-muted">{row.trend} · {row.evidenceCount} evidence</div>
            </div>
          ))}
        </div>
      ) : <div className="teacher-empty">No concepts are in this band right now.</div>}
    </section>
  );
}

function RingMetric({
  label,
  tone,
  value,
  max,
}: {
  label: string;
  tone: 'primary' | 'success' | 'warning' | 'neutral';
  value: number;
  max: number;
}) {
  const percent = Math.max(0, Math.min(100, Math.round((value / Math.max(max, 1)) * 100)));

  return (
    <div className={`teacher-ring-card tone-${tone}`}>
      <div className={`teacher-ring tone-${tone}`} style={{ ['--teacher-ring-value' as string]: percent }}>
        <span>{value}</span>
      </div>
      <strong>{label}</strong>
      <div className="teacher-muted">{percent}% share</div>
    </div>
  );
}
