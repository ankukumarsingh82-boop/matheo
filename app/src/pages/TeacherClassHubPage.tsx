import { useQuery } from '@tanstack/react-query';
import { BarChart3, BookOpen, ClipboardCheck, Users } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import ClassJoinCodePanel from '../components/teacher/ClassJoinCodePanel';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchClassWorksheets, fetchTeacherClass } from '../lib/queries';
import { collectRecentPublications, formatRelativeTime } from '../lib/teacherRecentPublications';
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
          action={{ label: 'Try again', onClick: () => void classRoom.refetch() }}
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
        <header className="teacher-hub-hero">
          <p className="teacher-picker-hero__eyebrow">{identity?.subjectLabel ?? 'Mathematics'}</p>
          <h1>{identity?.className ?? 'Class workspace'}</h1>
          <p className="teacher-muted">Choose what you want to do for this class.</p>
        </header>

        <ClassJoinCodePanel
          classId={classId}
          joinCode={classRoom.data?.joinCode}
          joinCodeEnabled={classRoom.data?.joinCodeEnabled}
          compact
        />

        <div className="teacher-hub-grid">
          <Link className="teacher-hub-card" to={`/app/teacher/classes/${classId}/students`}>
            <span className="teacher-hub-card__icon">
              <Users size={24} />
            </span>
            <strong>Student Analytics</strong>
            <span className="teacher-muted">View enrolled students and open individual analytics.</span>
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
          ) : recent.length ? (
            <div className="teacher-recent-list">
              {recent.map((item) => (
                <article className="teacher-recent-row" key={`${item.worksheetId}-${item.assignmentId}`}>
                  <div className="teacher-recent-row__copy">
                    <strong className="teacher-truncate">{item.title}</strong>
                    <span className="teacher-muted">{formatRelativeTime(item.publishedAt)}</span>
                  </div>
                  <div className="teacher-action-group">
                    <Link
                      className="teacher-action-chip"
                      to={`/app/teacher/classes/${classId}/assignments/${item.assignmentId}/grading`}
                    >
                      <ClipboardCheck size={14} />
                      Grading hub
                    </Link>
                    <Link
                      className="teacher-action-chip"
                      to={`/app/teacher/classes/${classId}/assignments/${item.assignmentId}/performance`}
                    >
                      <BarChart3 size={14} />
                      Class performance
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="teacher-empty">No worksheets published yet. Publish one from Make and publish worksheet.</div>
          )}
        </section>
      </div>
    </TeacherShell>
  );
}
