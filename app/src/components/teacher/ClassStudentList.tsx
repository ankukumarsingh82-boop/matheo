import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useMemo, useState } from 'react';
import { Archive, RefreshCw, Search, Trash2, UserPlus } from 'lucide-react';
import CopyTextButton from '../CopyTextButton';
import { Link } from 'react-router-dom';
import { addStudentToClass, archiveStudentInClass, fetchClassStudents, regenerateClassJoinCode, removeStudentFromClass } from '../../lib/queries';
import TeacherErrorState from './TeacherErrorState';
import TeacherScrollFrame from './TeacherScrollFrame';

export default function ClassStudentList({
  classId,
  joinCode,
}: {
  classId: string;
  joinCode?: string | null;
}) {
  const qc = useQueryClient();
  const [query, setQuery] = useState('');
  const [studentId, setStudentId] = useState('');
  const students = useQuery({ queryKey: ['class-students', classId], queryFn: () => fetchClassStudents(classId) });
  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['class-students', classId] });
    await qc.invalidateQueries({ queryKey: ['teacher-class', classId] });
  };
  const add = useMutation({
    mutationFn: () => addStudentToClass(classId, studentId),
    onSuccess: async () => {
      setStudentId('');
      await invalidate();
    },
  });
  const archive = useMutation({ mutationFn: (id: string) => archiveStudentInClass(classId, id), onSuccess: invalidate });
  const remove = useMutation({ mutationFn: (id: string) => removeStudentFromClass(classId, id), onSuccess: invalidate });
  const regenerate = useMutation({ mutationFn: () => regenerateClassJoinCode(classId), onSuccess: invalidate });
  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    return (students.data ?? []).filter((student) =>
      `${student.name} ${student.email ?? ''}`.toLowerCase().includes(needle),
    );
  }, [students.data, query]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (studentId.trim()) add.mutate();
  };

  if (students.error) {
    return <TeacherErrorState error={students.error} title="Student roster could not load" action={{ label: 'Try again', onClick: () => void students.refetch() }} />;
  }

  const joinUrl = joinCode ? `${window.location.origin}/app/join-class/${joinCode}` : '';

  return (
    <div className="teacher-command-grid">
      <section className="teacher-panel teacher-stack">
        <div className="teacher-section-head">
          <div>
            <h2>Roster</h2>
          </div>
          <label className="teacher-toolbar-search">
            <Search size={16} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search students" />
          </label>
        </div>

        {filtered.length ? (
          <TeacherScrollFrame auto={filtered.length <= 6} scrollbars="both" tone="table">
            <table className="teacher-table teacher-roster-table">
              <thead><tr><th>Name</th><th>Email</th><th>Grade</th><th>Analytics</th><th /></tr></thead>
              <tbody>
                {filtered.map((student) => (
                  <tr key={student.id}>
                    <td className="teacher-table__cell">
                      <div className="teacher-table__title teacher-truncate">{student.name}</div>
                    </td>
                    <td className="teacher-table__cell">
                      <div className="teacher-table__meta teacher-truncate">{student.email}</div>
                    </td>
                    <td>{student.gradeLevel?.replace('CLASS_', 'Class ') ?? '—'}</td>
                    <td>
                      <Link className="teacher-action-chip" to={`/app/teacher/classes/${classId}/students/${student.id}`}>Analytics</Link>
                    </td>
                    <td>
                      <div className="teacher-action-group">
                        <button className="teacher-action-chip" onClick={() => archive.mutate(student.id)} type="button">
                          <Archive size={14} /> Archive
                        </button>
                        <button className="teacher-action-chip" onClick={() => remove.mutate(student.id)} type="button">
                          <Trash2 size={14} /> Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TeacherScrollFrame>
        ) : <div className="teacher-empty">No enrolled students found.</div>}
      </section>

      <aside className="teacher-stack">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Join code</h2>
            </div>
          </div>
          <div className="teacher-join-card">
            <strong className="teacher-join-card__code">{joinCode ?? 'No class code yet'}</strong>
            <div className="teacher-inline-summary teacher-text-break">
              <span>{joinUrl || 'Generate a class code to start inviting students.'}</span>
            </div>
          </div>
          <div className="teacher-card-actions">
            <CopyTextButton
              className="teacher-button secondary"
              disabled={!joinUrl}
              idleLabel="Copy join link"
              showIcon
              value={joinUrl}
            />
            <button className="teacher-button ghost" onClick={() => regenerate.mutate()} type="button">
              <RefreshCw size={16} /> Regenerate
            </button>
          </div>
          {regenerate.error ? <TeacherErrorState error={regenerate.error} title="Could not regenerate class code" /> : null}
        </section>

        <section className="teacher-panel teacher-stack">
          <h2>Add student</h2>
          <form className="teacher-form" onSubmit={submit}>
            <input value={studentId} onChange={(event) => setStudentId(event.target.value)} placeholder="Email or student id" />
            <button className="teacher-button" type="submit" disabled={add.isPending}>
              <UserPlus size={16} /> Add student
            </button>
          </form>
          {add.error ? <TeacherErrorState error={add.error} title="Could not add student to class" /> : null}
          {archive.error ? <TeacherErrorState error={archive.error} title="Could not archive student" /> : null}
          {remove.error ? <TeacherErrorState error={remove.error} title="Could not remove student" /> : null}
        </section>
      </aside>
    </div>
  );
}
