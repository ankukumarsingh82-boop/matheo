import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, BarChart3, BookOpen } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import ClassHubHeader from '../components/teacher/ClassHubHeader';
import PublishedAssignmentsList from '../components/teacher/PublishedAssignmentsList';
import TeacherErrorState, { classLoadErrorAction } from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchClassWorksheets, fetchTeacherClass } from '../lib/queries';
import { collectRecentPublications } from '../lib/teacherRecentPublications';
import { deriveClassIdentity } from '../lib/teacherClassroom';

export default function TeacherClassHubPage() {
  const { classId = '' } = useParams();
  const classRoom = useQuery({
    queryKey: ['teacher-class', classId],
    queryFn: () => fetchTeacherClass(classId),
    enabled: !!classId,
  });
  const worksheets = useQuery({
    queryKey: ['class-worksheets', classId],
    queryFn: () => fetchClassWorksheets(classId),
    enabled: !!classId,
  });

  if (classRoom.error) {
    return (
      <TeacherShell backLabel="All classes" backTo="/app/teacher" title="Class">
        <TeacherErrorState
          error={classRoom.error}
          title="Class could not load"
          action={classLoadErrorAction(classRoom.error, () => void classRoom.refetch())}
        />
      </TeacherShell>
    );
  }

  const identity = classRoom.data ? deriveClassIdentity(classRoom.data) : null;
  const recent = collectRecentPublications(worksheets.data ?? [], 10);

  return (
    <TeacherShell
      backLabel="All classes"
      backTo="/app/teacher"
      title={identity?.className ?? 'Class'}
    >
      <div className="teacher-stack teacher-page-stack">
        <ClassHubHeader
          classId={classId}
          className={identity?.className ?? 'Class'}
          subjectLabel={identity?.subjectLabel ?? 'Mathematics'}
          studentCount={classRoom.data?.studentCount ?? 0}
          joinCode={classRoom.data?.joinCode}
          joinCodeEnabled={classRoom.data?.joinCodeEnabled}
        />

        <div className="teacher-hub-grid">
          <Link className="teacher-hub-card teacher-hub-card--insights" to={`/app/teacher/classes/${classId}/analytics`}>
            <span className="teacher-hub-card__icon" aria-hidden="true">
              <BarChart3 size={24} />
            </span>
            <span className="teacher-hub-card__view" aria-hidden="true">
              View
              <ArrowUpRight size={16} />
            </span>
            <strong>Class Analytics</strong>
            <span className="teacher-muted">View student progress and performance across your class.</span>
          </Link>

          <Link className="teacher-hub-card" to={`/app/teacher/classes/${classId}/worksheets`}>
            <span className="teacher-hub-card__icon">
              <BookOpen size={24} />
            </span>
            <strong>Make and publish worksheet</strong>
            <span className="teacher-muted">Generate, edit, and publish worksheets directly to this class.</span>
          </Link>
        </div>

        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Recently published</h2>
              <p className="teacher-muted">Last 10 worksheets published to this class.</p>
            </div>
          </div>

          {worksheets.isLoading ? (
            <div className="teacher-empty">Loading recent publications…</div>
          ) : (
            <PublishedAssignmentsList classId={classId} items={recent} />
          )}
        </section>
      </div>
    </TeacherShell>
  );
}
