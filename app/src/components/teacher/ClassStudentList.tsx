import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useMemo, useState } from 'react';
import { Archive, Copy, RefreshCw, Search, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { addStudentToClass, archiveStudentInClass, fetchClassStudents, regenerateClassJoinCode } from '../../lib/queries';
import TeacherErrorState from './TeacherErrorState';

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
  const regenerate = useMutation({ mutationFn: () => regenerateClassJoinCode(classId), onSuccess: invalidate });
  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    return (students.data ?? []).filter((student) =>
      `${student.name} ${student.email}`.toLowerCase().includes(needle),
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
            <p className="teacher-muted">Search, add, and open student analytics without leaving the class workspace.</p>
          </div>
          <label className="teacher-toolbar-search">
            <Search size={16} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search enrolled students" />
          </label>
        </div>

        {filtered.length ? (
          <div className="teacher-table-wrap">
            <table className="teacher-table">
              <thead><tr><th>Name</th><th>Email</th><th>Grade</th><th>Analytics</th><th /></tr></thead>
              <tbody>
                {filtered.map((student) => (
                  <tr key={student.id}>
                    <td>{student.name}</td>
                    <td className="teacher-text-break">{student.email}</td>
                    <td>{student.gradeLevel?.replace('CLASS_', 'Class ') ?? '—'}</td>
                    <td>
                      <Link className="teacher-link-inline" to={`/app/teacher/classes/${classId}/students/${student.id}`}>
                        Open
                      </Link>
                    </td>
                    <td>
                      <button className="teacher-button ghost" onClick={() => archive.mutate(student.id)} type="button">
                        <Archive size={16} /> Archive
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="teacher-empty">No enrolled students found.</div>}
      </section>

      <aside className="teacher-stack">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Join code</h2>
              <p className="teacher-muted">Share this code or link so students can join the class.</p>
            </div>
          </div>
          <div className="teacher-join-card">
            <strong className="teacher-join-card__code">{joinCode ?? 'No class code yet'}</strong>
            <div className="teacher-inline-summary teacher-text-break">
              <span>{joinUrl || 'Generate a class code to start inviting students.'}</span>
            </div>
          </div>
          <div className="teacher-card-actions">
            <button className="teacher-button secondary" disabled={!joinUrl} onClick={() => navigator.clipboard?.writeText(joinUrl)} type="button">
              <Copy size={16} /> Copy join link
            </button>
            <button className="teacher-button ghost" onClick={() => regenerate.mutate()} type="button">
              <RefreshCw size={16} /> Regenerate
            </button>
          </div>
          {regenerate.error ? <TeacherErrorState error={regenerate.error} title="Could not regenerate class code" /> : null}
        </section>

        <section className="teacher-panel teacher-stack">
          <h2>Add student</h2>
          <form className="teacher-form" onSubmit={submit}>
            <input value={studentId} onChange={(event) => setStudentId(event.target.value)} placeholder="Student email or id" />
            <button className="teacher-button" type="submit" disabled={add.isPending}>
              <UserPlus size={16} /> Add student
            </button>
          </form>
          {add.error ? <TeacherErrorState error={add.error} title="Could not add student to class" /> : null}
          {archive.error ? <TeacherErrorState error={archive.error} title="Could not archive student" /> : null}
        </section>
      </aside>
    </div>
  );
}
