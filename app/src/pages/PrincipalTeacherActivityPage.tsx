import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import PrincipalShell from '../components/principal/PrincipalShell';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { fetchPrincipalTeacherActivity, fetchPrincipalTeachers } from '../lib/queries';
import { buildTeacherClassName } from '../lib/teacherClassroom';

export default function PrincipalTeacherActivityPage() {
  const { teacherId = '' } = useParams();
  const teachers = useQuery({ queryKey: ['principal-teachers'], queryFn: fetchPrincipalTeachers });
  const activity = useQuery({
    queryKey: ['principal-teacher-activity', teacherId],
    queryFn: () => fetchPrincipalTeacherActivity(teacherId),
    enabled: Boolean(teacherId),
  });
  const teacher = teachers.data?.find((row) => row.id === teacherId);

  return (
    <PrincipalShell title={teacher?.name ?? 'Teacher activity'}>
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>{teacher?.name ?? 'Teacher'}</h1>
            <p className="teacher-muted">Published worksheets and how many students have sent them back.</p>
          </div>
        </div>
        {activity.error ? (
          <TeacherErrorState error={activity.error} title="Activity could not load" action={{ label: 'Try again', onClick: () => void activity.refetch() }} />
        ) : null}
        {(activity.data ?? []).map((classRoom) => (
          <section className="teacher-panel teacher-stack" key={classRoom.id}>
            <h2>{buildTeacherClassName(classRoom)}</h2>
            {classRoom.assignments.map((assignment) => {
              const pct = assignment.totalCount ? Math.round((assignment.submittedCount / assignment.totalCount) * 100) : 0;
              return (
                <Link className="teacher-feed-item" key={assignment.id} to={`/app/principal/assignments/${assignment.id}`}>
                  <div className="teacher-stack" style={{ gap: 6, width: '100%' }}>
                    <strong>{assignment.title}</strong>
                    <div className="teacher-muted">
                      {assignment.submittedCount} of {assignment.totalCount} submitted
                    </div>
                    <div className="principal-progress" aria-hidden="true">
                      <span style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </Link>
              );
            })}
            {!classRoom.assignments.length ? <div className="teacher-muted">Nothing published in this class yet.</div> : null}
          </section>
        ))}
        {activity.data && !activity.data.length ? <div className="teacher-empty">This teacher has no school classes right now.</div> : null}
      </div>
    </PrincipalShell>
  );
}
