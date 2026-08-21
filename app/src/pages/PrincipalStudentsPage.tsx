import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PrincipalShell from '../components/principal/PrincipalShell';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import {
  addPrincipalStudent,
  detachPrincipalStudent,
  fetchPrincipalClasses,
  fetchPrincipalStudents,
} from '../lib/queries';
import { buildTeacherClassName } from '../lib/teacherClassroom';

type PendingDetach = {
  id: string;
  name: string;
};

export default function PrincipalStudentsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [email, setEmail] = useState('');
  const [classId, setClassId] = useState('');
  const [pending, setPending] = useState<PendingDetach | null>(null);
  const students = useQuery({
    queryKey: ['principal-students', search],
    queryFn: () => fetchPrincipalStudents(search || undefined),
  });
  const classes = useQuery({ queryKey: ['principal-classes'], queryFn: fetchPrincipalClasses });
  const add = useMutation({
    mutationFn: addPrincipalStudent,
    onSuccess: () => {
      setEmail('');
      void qc.invalidateQueries({ queryKey: ['principal-students'] });
      void qc.invalidateQueries({ queryKey: ['principal-overview'] });
    },
  });
  const detach = useMutation({
    mutationFn: detachPrincipalStudent,
    onSuccess: () => {
      setPending(null);
      void qc.invalidateQueries({ queryKey: ['principal-students'] });
      void qc.invalidateQueries({ queryKey: ['principal-overview'] });
    },
  });

  const onAdd = (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !classId) return;
    add.mutate({ email: email.trim(), classId });
  };

  return (
    <PrincipalShell title="Students">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Students</h1>
            <p className="teacher-muted">See which classes a student is in. Removing them from school does not delete their account.</p>
          </div>
        </div>

        <section className="teacher-panel teacher-stack">
          <h2>Add a student to a class</h2>
          <form className="principal-form-row" onSubmit={onAdd}>
            <input
              className="teacher-input"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Student email"
              type="email"
              value={email}
            />
            <select className="teacher-input" onChange={(event) => setClassId(event.target.value)} value={classId}>
              <option value="">Choose class</option>
              {(classes.data ?? []).map((classRoom) => (
                <option key={classRoom.id} value={classRoom.id}>{buildTeacherClassName(classRoom)}</option>
              ))}
            </select>
            <button className="teacher-button" disabled={add.isPending} type="submit">Add</button>
          </form>
          {add.error ? <TeacherErrorState error={add.error} title="Could not add student" /> : null}
        </section>

        <input
          className="teacher-input"
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by name or email"
          value={search}
        />
        {students.error ? (
          <TeacherErrorState error={students.error} title="Students could not load" action={{ label: 'Try again', onClick: () => void students.refetch() }} />
        ) : null}
        {detach.error ? <TeacherErrorState error={detach.error} title="Could not remove student" /> : null}

        <div className="teacher-stack">
          {(students.data ?? []).map((student) => (
            <section className="teacher-feed-item principal-student-card" key={student.id}>
              <div className="principal-student-card__person">
                <span className="teacher-join-card__label">Student</span>
                <strong>{student.name}</strong>
                <div className="teacher-muted">{student.email}</div>
              </div>
              <div className="principal-student-card__classes">
                <span className="teacher-join-card__label">Classes</span>
                <div className="principal-chip-row">
                  {student.classes.map((classRoom) => (
                    <span className="teacher-chip" key={classRoom.id}>{classRoom.name}</span>
                  ))}
                </div>
              </div>
              <div className="principal-student-card__actions">
                <button
                  className="teacher-button ghost"
                  onClick={() => setPending({ id: student.id, name: student.name })}
                  type="button"
                >
                  Remove from school
                </button>
              </div>
            </section>
          ))}
        </div>
        {students.data && !students.data.length ? <div className="teacher-empty">No students enrolled in school classes.</div> : null}
      </div>

      {pending ? (
        <div className="teacher-modal-backdrop" onClick={() => !detach.isPending && setPending(null)} role="presentation">
          <section
            aria-labelledby="remove-student-title"
            aria-modal="true"
            className="teacher-modal teacher-panel teacher-stack"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div className="teacher-section-head">
              <div>
                <h2 id="remove-student-title">Are you sure you want to remove this student?</h2>
                <p className="teacher-muted">
                  {pending.name} will be removed from school classes.
                </p>
              </div>
            </div>
            <div className="teacher-card-actions">
              <button
                className="teacher-button ghost"
                disabled={detach.isPending}
                onClick={() => setPending(null)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="teacher-button"
                disabled={detach.isPending}
                onClick={() => detach.mutate(pending.id)}
                type="button"
              >
                {detach.isPending ? 'Removing…' : 'Yes, remove'}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </PrincipalShell>
  );
}
