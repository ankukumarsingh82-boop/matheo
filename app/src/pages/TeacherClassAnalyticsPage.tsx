import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import AnalyticsSection from '../components/teacher/analytics/AnalyticsSection';
import ClassKpiCards from '../components/teacher/analytics/ClassKpiCards';
import ClassWeakConceptsChart from '../components/teacher/analytics/ClassWeakConceptsChart';
import PriorityStudentsPanel from '../components/teacher/analytics/PriorityStudentsPanel';
import PublishedAssignmentsList from '../components/teacher/PublishedAssignmentsList';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchClassAnalyticsOverview, fetchClassWorksheets } from '../lib/queries';
import { collectRecentPublications } from '../lib/teacherRecentPublications';

export default function TeacherClassAnalyticsPage() {
  const { classId = '' } = useParams();
  const overview = useQuery({
    queryKey: ['class-analytics-overview', classId],
    queryFn: () => fetchClassAnalyticsOverview(classId),
    enabled: !!classId,
  });
  const worksheets = useQuery({
    queryKey: ['class-worksheets', classId],
    queryFn: () => fetchClassWorksheets(classId),
    enabled: !!classId,
  });

  const error = overview.error ?? worksheets.error;

  if (error) {
    return (
      <TeacherShell backLabel="Back to class" backTo={`/app/teacher/classes/${classId}`} title="Class analytics">
        <TeacherErrorState
          error={error}
          title="Class analytics could not load"
          action={{
            label: 'Try again',
            onClick: () => {
              void overview.refetch();
              void worksheets.refetch();
            },
          }}
        />
      </TeacherShell>
    );
  }

  const data = overview.data;
  const publishedAssignments = collectRecentPublications(worksheets.data ?? []);

  return (
    <TeacherShell backLabel="Back to class" backTo={`/app/teacher/classes/${classId}`} title="Class analytics">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Class Analytics</h1>
            <p className="teacher-muted">See who needs help and how the class is performing.</p>
          </div>
          <div className="teacher-action-group">
            <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}/students`}>
              View all students
            </Link>
            <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}`}>
              Back to class hub
            </Link>
          </div>
        </div>

        {!data ? (
          <div className="teacher-empty teacher-panel">Loading class analytics…</div>
        ) : (
          <div className="teacher-stack">
            <ClassKpiCards kpis={data.kpis} />

            <AnalyticsSection
              description="Students who may need support today."
              title="Priority students"
            >
              <PriorityStudentsPanel classId={classId} students={data.priorityStudents} />
            </AnalyticsSection>

            <AnalyticsSection
              description="Concepts where the class average is lowest."
              title="Class weak concepts"
            >
              <ClassWeakConceptsChart concepts={data.classWeakConcepts} />
            </AnalyticsSection>

            <AnalyticsSection
              description="All worksheets published to this class."
              title="Published assignments"
            >
              {worksheets.isLoading ? (
                <div className="teacher-empty">Loading published assignments…</div>
              ) : (
                <PublishedAssignmentsList classId={classId} items={publishedAssignments} />
              )}
            </AnalyticsSection>
          </div>
        )}
      </div>
    </TeacherShell>
  );
}
