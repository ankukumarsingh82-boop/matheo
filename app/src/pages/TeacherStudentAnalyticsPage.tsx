import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import AnalyticsSection from '../components/teacher/analytics/AnalyticsSection';
import StudentAtAGlance from '../components/teacher/analytics/StudentAtAGlance';
import WorkHistoryTabs from '../components/teacher/analytics/WorkHistoryTabs';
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

  if (analytics.error) {
    return (
      <TeacherShell backLabel="Back to students" backTo={`/app/teacher/classes/${classId}/students`} title="Student analytics">
        <TeacherErrorState
          error={analytics.error}
          title="Student analytics could not load"
          action={{ label: 'Try again', onClick: () => void analytics.refetch() }}
        />
      </TeacherShell>
    );
  }

  const data = analytics.data;

  return (
    <TeacherShell
      backLabel="Back to students"
      backTo={`/app/teacher/classes/${classId}/students`}
      title={data?.student.name ?? 'Student analytics'}
    >
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>{data?.student.name ?? 'Student Analytics'}</h1>
            <p className="teacher-muted">Individual performance for this class.</p>
          </div>
          {classId ? (
            <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}/students`}>
              Back to students
            </Link>
          ) : null}
        </div>

        {!data ? (
          <div className="teacher-empty teacher-panel">Loading analytics…</div>
        ) : (
          <div className="teacher-stack">
            <StudentAtAGlance data={data} />

            <div className="teacher-command-grid teacher-command-grid--equal">
              <AnalyticsSection title="Concept mastery">
                <div className="teacher-empty">upcoming</div>
              </AnalyticsSection>

              <AnalyticsSection title="Common mistakes">
                <div className="teacher-empty">upcoming</div>
              </AnalyticsSection>
            </div>

            <AnalyticsSection title="Work history">
              <WorkHistoryTabs classId={classId} data={data} />
            </AnalyticsSection>
          </div>
        )}
      </div>
    </TeacherShell>
  );
}
