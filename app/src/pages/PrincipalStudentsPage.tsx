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

export default function PrincipalStudentsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [email, setEmail] = useState('');
  const [classId, setClassId] = useState('');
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

        {(students.data ?? []).map((student) => (
          <section className="teacher-panel teacher-stack" key={student.id}>
            <div>
              <h2>{student.name}</h2>
              <div className="teacher-muted">{student.email}</div>
            </div>
            <div className="principal-chip-row">
              {student.classes.map((classRoom) => (
                <span className="teacher-chip" key={classRoom.id}>{classRoom.name}</span>
              ))}
            </div>
            <button
              className="teacher-button teacher-button--ghost"
              onClick={() => {
                if (window.confirm(`${student.name} will be removed from school classes. Their personal account stays. Continue?`)) {
                  detach.mutate(student.id);
                }
              }}
              type="button"
            >
              Remove from school
            </button>
          </section>
        ))}
        {students.data && !students.data.length ? <div className="teacher-empty">No students enrolled in school classes.</div> : null}
      </div>
    </PrincipalShell>
  );
}
