import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import PublishedAssignmentsList from '../components/teacher/PublishedAssignmentsList';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchClassWorksheets } from '../lib/queries';
import { collectRecentPublications } from '../lib/teacherRecentPublications';

export default function TeacherClassPublishedAssignmentsPage() {
  const { classId = '' } = useParams();
  const worksheets = useQuery({
    queryKey: ['class-worksheets', classId],
    queryFn: () => fetchClassWorksheets(classId),
    enabled: !!classId,
  });

  if (worksheets.error) {
    return (
      <TeacherShell
        backLabel="Back to analytics"
        backTo={`/app/teacher/classes/${classId}/analytics`}
        title="Published assignments"
      >
        <TeacherErrorState
          error={worksheets.error}
          title="Published assignments could not load"
          action={{ label: 'Try again', onClick: () => void worksheets.refetch() }}
        />
      </TeacherShell>
    );
  }

  const publishedAssignments = collectRecentPublications(worksheets.data ?? []);

  return (
    <TeacherShell
      backLabel="Back to analytics"
      backTo={`/app/teacher/classes/${classId}/analytics`}
      title="Published assignments"
    >
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Published assignments</h1>
            <p className="teacher-muted">All worksheets published to this class.</p>
          </div>
          <div className="teacher-action-group">
            <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}/analytics`}>
              Class analytics
            </Link>
            <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}`}>
              Back to class hub
            </Link>
          </div>
        </div>

        <section className="teacher-panel teacher-stack">
          {worksheets.isLoading ? (
            <div className="teacher-empty">Loading published assignments…</div>
          ) : (
            <PublishedAssignmentsList classId={classId} items={publishedAssignments} />
          )}
        </section>
      </div>
    </TeacherShell>
  );
}
