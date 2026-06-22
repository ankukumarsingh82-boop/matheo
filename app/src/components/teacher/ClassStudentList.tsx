import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useMemo, useState } from 'react';
import { Archive, Search, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { addStudentToClass, archiveStudentInClass, fetchClassStudents } from '../../lib/queries';

export default function ClassStudentList({ classId }: { classId: string }) {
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

  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-two">
        <label className="teacher-search">
          <Search size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search enrolled students" />
        </label>
        <form className="teacher-form" onSubmit={submit} style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
          <input value={studentId} onChange={(e) => setStudentId(e.target.value)} placeholder="Student email or id" />
          <button className="teacher-button" type="submit"><UserPlus size={16} /> Add</button>
        </form>
      </div>
      {filtered.length ? (
        <table className="teacher-table">
          <thead><tr><th>Name</th><th>Email</th><th>Grade</th><th /></tr></thead>
          <tbody>
            {filtered.map((student) => (
              <tr key={student.id}>
                <td><Link to={`/teacher/classes/${classId}/students/${student.id}`}>{student.name}</Link></td>
                <td>{student.email}</td>
                <td>{student.gradeLevel?.replace('CLASS_', 'Class ') ?? '—'}</td>
                <td><button className="teacher-button ghost" onClick={() => archive.mutate(student.id)} type="button"><Archive size={16} /> Archive</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <div className="teacher-empty">No enrolled students found.</div>}
    </section>
  );
}
