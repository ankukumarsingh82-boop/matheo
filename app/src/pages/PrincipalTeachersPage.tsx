import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PrincipalShell from '../components/principal/PrincipalShell';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { useAuth } from '../context/AuthContext';
import { fetchPrincipalTeachers, removePrincipalTeacher, type PrincipalTeacherRow } from '../lib/queries';
import { apiErrorMessage } from '../lib/api';

export default function PrincipalTeachersPage() {
  const qc = useQueryClient();
  const { impersonate } = useAuth();
  const [pendingRemove, setPendingRemove] = useState<PrincipalTeacherRow | null>(null);
  const teachers = useQuery({ queryKey: ['principal-teachers'], queryFn: fetchPrincipalTeachers });
  const remove = useMutation({
    mutationFn: ({ teacherId, keepClasses }: { teacherId: string; keepClasses: boolean }) =>
      removePrincipalTeacher(teacherId, { keepClasses }),
    onSuccess: () => {
      setPendingRemove(null);
      void qc.invalidateQueries({ queryKey: ['principal-teachers'] });
      void qc.invalidateQueries({ queryKey: ['principal-overview'] });
      void qc.invalidateQueries({ queryKey: ['principal-classes'] });
    },
  });

  const askRemove = (teacher: PrincipalTeacherRow) => {
    if (!teacher.classCount) {
      if (window.confirm(`${teacher.name} will leave the school. Continue?`)) {
        remove.mutate({ teacherId: teacher.id, keepClasses: true });
      }
      return;
    }
    setPendingRemove(teacher);
  };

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
                  onClick={() => askRemove(teacher)}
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

      {pendingRemove ? (
        <div
          className="teacher-modal-backdrop"
          onClick={() => {
            if (!remove.isPending) setPendingRemove(null);
          }}
        >
          <div
            className="teacher-modal"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-labelledby="principal-remove-title"
            aria-modal="true"
          >
            <div className="teacher-modal__header">
              <h2 id="principal-remove-title">Remove {pendingRemove.name} from the school?</h2>
              <button
                className="teacher-modal__close"
                disabled={remove.isPending}
                onClick={() => setPendingRemove(null)}
                type="button"
                aria-label="Cancel"
              >
                ×
              </button>
            </div>
            <div className="teacher-modal__body teacher-stack">
              <p className="principal-remove-highlight">
                {pendingRemove.name} has {pendingRemove.classCount}{' '}
                {pendingRemove.classCount === 1 ? 'class' : 'classes'}. Choose whether those classes
                (and their students) stay here or leave with the teacher.
              </p>
              <div className="principal-remove-choices">
                <button
                  className="principal-remove-choice"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate({ teacherId: pendingRemove.id, keepClasses: true })}
                  type="button"
                >
                  <strong>Keep classes at this school</strong>
                  <span>Unassigned, waiting for a new teacher. Students stay here.</span>
                </button>
                <button
                  className="principal-remove-choice"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate({ teacherId: pendingRemove.id, keepClasses: false })}
                  type="button"
                >
                  <strong>Let {pendingRemove.name} take the classes</strong>
                  <span>She keeps the classes and students. They leave this school.</span>
                </button>
              </div>
            </div>
            <div className="teacher-modal__footer">
              <button
                className="teacher-button ghost"
                disabled={remove.isPending}
                onClick={() => setPendingRemove(null)}
                type="button"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </PrincipalShell>
  );
}
