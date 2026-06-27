import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useMemo, useState } from 'react';
import { Archive, Copy, RefreshCw, Search, Trash2, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import TeacherErrorState from './TeacherErrorState';
import {
  addStudentToClass,
  archiveStudentInClass,
  fetchClassStudents,
  regenerateClassJoinCode,
  removeStudentFromClass,
  type TeacherClassRow,
} from '../../lib/queries';

export default function ClassStudentList({
  classId,
  classRoom,
}: {
  classId: string;
  classRoom: TeacherClassRow | undefined;
}) {
  const qc = useQueryClient();
  const [query, setQuery] = useState('');
  const [studentId, setStudentId] = useState('');
  const students = useQuery({ queryKey: ['class-students', classId], queryFn: () => fetchClassStudents(classId) });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['class-students', classId] });
  const add = useMutation({
    mutationFn: () => addStudentToClass(classId, studentId),
    onSuccess: async () => {
      setStudentId('');
      await invalidate();
    },
  });
  const archive = useMutation({ mutationFn: (id: string) => archiveStudentInClass(classId, id), onSuccess: invalidate });
  const remove = useMutation({ mutationFn: (id: string) => removeStudentFromClass(classId, id), onSuccess: invalidate });
  const regenerate = useMutation({
    mutationFn: () => regenerateClassJoinCode(classId),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['teacher-class', classId] }),
        qc.invalidateQueries({ queryKey: ['teacher-classes'] }),
      ]);
    },
  });
  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    return (students.data ?? []).filter((student) =>
      `${student.name} ${student.email}`.toLowerCase().includes(needle),
    );
  }, [students.data, query]);
  const joinLink = classRoom?.joinCode ? `${window.location.origin}/app/join-class/${classRoom.joinCode}` : '';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (studentId.trim()) add.mutate();
  };

  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-two">
        <div className="teacher-subpanel teacher-stack">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Join code</div>
              <h2>{classRoom?.joinCode ?? 'No code yet'}</h2>
            </div>
            <span className="teacher-chip subtle">{classRoom?.joinCodeEnabled ? 'Enabled' : 'Disabled'}</span>
          </div>
          <p className="teacher-muted">Share the join link with students or regenerate the code if you need a fresh invite.</p>
          <div className="teacher-inline-actions">
            <button className="teacher-button secondary" type="button" onClick={() => navigator.clipboard?.writeText(joinLink)} disabled={!joinLink}>
              <Copy size={16} />
              Copy join link
            </button>
            <button className="teacher-button ghost" type="button" onClick={() => regenerate.mutate()} disabled={regenerate.isPending}>
              <RefreshCw size={16} />
              Regenerate code
            </button>
          </div>
          {regenerate.isError ? <TeacherErrorState error={regenerate.error} title="Join code update failed" /> : null}
        </div>
        <div className="teacher-subpanel teacher-stack">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Add student</div>
              <h2>Invite directly</h2>
            </div>
          </div>
          <form className="teacher-form" onSubmit={submit}>
            <input value={studentId} onChange={(e) => setStudentId(e.target.value)} placeholder="Student email or id" />
            <button className="teacher-button" type="submit"><UserPlus size={16} /> Add student</button>
          </form>
          {add.isError ? <TeacherErrorState error={add.error} title="Student could not be added" /> : null}
        </div>
      </div>

      <div className="teacher-two">
        <label className="teacher-search">
          <Search size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search enrolled students" />
        </label>
        <div className="teacher-row teacher-row-wrap">
          <strong>{filtered.length}</strong>
          <span className="teacher-muted">students in view</span>
        </div>
      </div>
      {students.isError ? <TeacherErrorState error={students.error} title="Student roster could not load" /> : null}
      {archive.isError ? <TeacherErrorState error={archive.error} title="Student archive failed" /> : null}
      {remove.isError ? <TeacherErrorState error={remove.error} title="Student removal failed" /> : null}
      {filtered.length ? (
        <div className="teacher-table-wrap">
          <table className="teacher-table">
            <thead><tr><th>Name</th><th>Email</th><th>Grade</th><th>Actions</th></tr></thead>
            <tbody>
              {filtered.map((student) => (
                <tr key={student.id}>
                  <td><Link to={`/app/teacher/classes/${classId}/students/${student.id}`}>{student.name}</Link></td>
                  <td>{student.email}</td>
                  <td>{student.gradeLevel?.replace('CLASS_', 'Class ') ?? '—'}</td>
                  <td>
                    <div className="teacher-inline-actions">
                      <button className="teacher-button ghost" onClick={() => archive.mutate(student.id)} type="button"><Archive size={16} /> Archive</button>
                      <button className="teacher-button ghost" onClick={() => remove.mutate(student.id)} type="button"><Trash2 size={16} /> Remove</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="teacher-empty">No enrolled students found.</div>}
    </section>
  );
}
