import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import ErrorPatternProfile from '../components/teacher/ErrorPatternProfile';
import StudentAnalyticsDrawer from '../components/teacher/StudentAnalyticsDrawer';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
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

  return (
    <TeacherShell>
      {analytics.isError ? <TeacherErrorState error={analytics.error} title="Student analytics could not load" /> : null}
      <div className="teacher-page-head">
        <div>
          <div className="teacher-eyebrow">Student analytics</div>
          <h1>{data?.student.name ?? 'Student analytics'}</h1>
          <p className="teacher-muted">{data?.student.email ?? 'Loading student profile'}</p>
        </div>
      </div>
      {!data ? <div className="teacher-empty teacher-panel">Loading analytics...</div> : (
        <div className="teacher-stack">
          <div className="teacher-kpi-strip">
            <div className="teacher-panel"><div className="teacher-muted">Very Weak</div><h2>{data.veryWeakConcepts.length}</h2></div>
            <div className="teacher-panel"><div className="teacher-muted">Weak</div><h2>{data.weakConcepts.length}</h2></div>
            <div className="teacher-panel"><div className="teacher-muted">Attempts</div><h2>{data.masteryAttempts.length}</h2></div>
            <div className="teacher-panel"><div className="teacher-muted">Error Patterns</div><h2>{data.errorPatternProfile.length}</h2></div>
          </div>
          <StudentAnalyticsDrawer analytics={data} />
          <section className="teacher-panel">
            <div className="teacher-panel-header">
              <div>
                <div className="teacher-eyebrow">Assignment history</div>
                <h2>Marks and answer copies</h2>
              </div>
            </div>
            <div className="teacher-table-wrap">
              <table className="teacher-table">
                <thead><tr><th>Assignment</th><th>Status</th><th>Marks</th><th>Answer copies</th></tr></thead>
                <tbody>
                  {data.assignments.map((assignment) => (
                    <tr key={assignment.assignmentId}>
                      <td>{assignment.title}</td>
                      <td>{assignment.status}</td>
                      <td>{assignment.marksScored ?? '—'} / {assignment.maxMarks ?? '—'}</td>
                      <td>
                        <div className="teacher-inline-actions">
                          {assignment.answerCopies.length ? assignment.answerCopies.map((copy) => (
                            <a
                              className="teacher-link-row"
                              href={copy.fileUrl ?? '#'}
                              key={copy.id}
                              target={copy.fileUrl ? '_blank' : undefined}
                              rel="noreferrer"
                            >
                              {copy.fileName ?? copy.kind}
                            </a>
                          )) : <span className="teacher-muted">No copy</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <div className="teacher-two">
            <ConceptPanel title="Very Weak Concepts" rows={data.veryWeakConcepts} />
            <ConceptPanel title="Weak Concepts" rows={data.weakConcepts} />
          </div>
          <section className="teacher-panel">
            <div className="teacher-panel-header">
              <div>
                <div className="teacher-eyebrow">Error pattern profile</div>
                <h2>Recurring mistake signatures</h2>
              </div>
            </div>
            <div style={{ marginTop: 14 }}><ErrorPatternProfile patterns={data.errorPatternProfile} /></div>
          </section>
          <section className="teacher-panel">
            <div className="teacher-panel-header">
              <div>
                <div className="teacher-eyebrow">History</div>
                <h2>Recent mastery attempts</h2>
              </div>
            </div>
            <div className="teacher-table-wrap">
              <table className="teacher-table">
                <thead><tr><th>Problem</th><th>Result</th><th>Duration</th><th>Errors</th></tr></thead>
                <tbody>
                  {data.masteryAttempts.slice(0, 20).map((attempt) => (
                    <tr key={attempt.attemptId}>
                      <td>{attempt.source}</td>
                      <td>{attempt.isCorrect ? 'Correct' : 'Review'}</td>
                      <td>{attempt.durationSec}s</td>
                      <td>{attempt.errorCodes.join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </TeacherShell>
  );
}

function ConceptPanel({ title, rows }: { title: string; rows: Array<{ conceptId: string; name: string; masteryScore: number; trend: string; evidenceCount: number }> }) {
  return (
    <section className="teacher-panel teacher-stack">
      <h2>{title}</h2>
      {rows.length ? rows.map((row) => (
        <div className="teacher-row" key={row.conceptId}>
          <div><strong>{row.name}</strong><div className="teacher-muted">{row.trend} · {row.evidenceCount} evidence points</div></div>
          <span className="teacher-chip">{Math.round(row.masteryScore)}%</span>
        </div>
      )) : <div className="teacher-empty">No concepts in this band.</div>}
    </section>
  );
}
