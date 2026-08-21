import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PrincipalShell from '../components/principal/PrincipalShell';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { useAuth } from '../context/AuthContext';
import { fetchPrincipalTeachers, removePrincipalTeacher } from '../lib/queries';
import { apiErrorMessage } from '../lib/api';

export default function PrincipalTeachersPage() {
  const qc = useQueryClient();
  const { impersonate } = useAuth();
  const teachers = useQuery({ queryKey: ['principal-teachers'], queryFn: fetchPrincipalTeachers });
  const remove = useMutation({
    mutationFn: removePrincipalTeacher,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['principal-teachers'] });
      void qc.invalidateQueries({ queryKey: ['principal-overview'] });
      void qc.invalidateQueries({ queryKey: ['principal-classes'] });
    },
  });

  return (
    <PrincipalShell title="Teachers">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Teachers</h1>
            <p className="teacher-muted">See what each teacher has published, reassign classes, or look around as them.</p>
          </div>
        </div>
        {teachers.error ? (
          <TeacherErrorState error={teachers.error} title="Teachers could not load" action={{ label: 'Try again', onClick: () => void teachers.refetch() }} />
        ) : null}
        {remove.error ? <TeacherErrorState error={remove.error} title="Could not remove teacher" /> : null}
        <div className="teacher-stack">
          {(teachers.data ?? []).map((teacher) => (
            <section className="teacher-feed-item principal-teacher-card" key={teacher.id}>
              <div className="principal-teacher-card__person">
                <span className="teacher-join-card__label">Teacher</span>
                <strong>{teacher.name}</strong>
                <div className="teacher-muted">{teacher.email}</div>
              </div>
              <div className="principal-teacher-card__stat">
                <span className="teacher-join-card__label">Classes</span>
                <strong>{teacher.classCount}</strong>
              </div>
              <div className="principal-teacher-card__stat">
                <span className="teacher-join-card__label">Published</span>
                <strong>{teacher.publishedAssignmentCount}</strong>
              </div>
              <div className="principal-teacher-card__actions teacher-card-actions">
                <Link className="teacher-button" to={`/app/principal/teachers/${teacher.id}`}>View activity</Link>
                <button
                  className="teacher-button ghost"
                  onClick={() => {
                    if (window.confirm(`Open ${teacher.name}'s workspace? Your actions will be recorded.`)) {
                      void impersonate(teacher.id).catch((error) => window.alert(apiErrorMessage(error)));
                    }
                  }}
                  type="button"
                >
                  Login as
                </button>
                <button
                  className="teacher-button ghost"
                  onClick={() => {
                    if (window.confirm(`${teacher.name} will leave the school. Their classes stay, waiting for a new teacher. Continue?`)) {
                      remove.mutate(teacher.id);
                    }
                  }}
                  type="button"
                >
                  Remove from school
                </button>
              </div>
            </section>
          ))}
        </div>
        {teachers.data && !teachers.data.length ? <div className="teacher-empty">No teachers have joined this school yet.</div> : null}
      </div>
    </PrincipalShell>
  );
}
