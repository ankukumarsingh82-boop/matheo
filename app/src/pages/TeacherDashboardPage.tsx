import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Plus } from 'lucide-react';
import TeacherShell from '../components/teacher/TeacherShell';
import ClassCard from '../components/teacher/ClassCard';
import { createTeacherClass, fetchTeacherClasses } from '../lib/queries';

export default function TeacherDashboardPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('CLASS_10');
  const classes = useQuery({ queryKey: ['teacher-classes'], queryFn: fetchTeacherClasses });
  const create = useMutation({
    mutationFn: () => createTeacherClass({ name, gradeLevel, subject: 'math' }),
    onSuccess: async () => {
      setName('');
      await qc.invalidateQueries({ queryKey: ['teacher-classes'] });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) create.mutate();
  };

  return (
    <TeacherShell>
      <div className="teacher-page-head">
        <div>
          <h1>Teacher Dashboard</h1>
          <p className="teacher-muted">Class readiness, homework flow, and weak concept tracking in one workspace.</p>
        </div>
      </div>
      <div className="teacher-kpi-strip">
        <div className="teacher-panel"><div className="teacher-muted">Classes</div><h2>{classes.data?.length ?? 0}</h2></div>
        <div className="teacher-panel"><div className="teacher-muted">Students</div><h2>{classes.data?.reduce((sum, row) => sum + row.studentCount, 0) ?? 0}</h2></div>
        <div className="teacher-panel"><div className="teacher-muted">Homework</div><h2>{classes.data?.reduce((sum, row) => sum + row.assignmentCount, 0) ?? 0}</h2></div>
        <div className="teacher-panel"><div className="teacher-muted">Pending</div><h2>{classes.data?.reduce((sum, row) => sum + (row.pendingSubmissionsCount ?? 0), 0) ?? 0}</h2></div>
      </div>
      <div className="teacher-two" style={{ alignItems: 'start' }}>
        <section className="teacher-panel">
          <h2>Create Class</h2>
          <form className="teacher-form" onSubmit={submit} style={{ marginTop: 14 }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Class name" />
            <select value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)}>
              {['CLASS_7', 'CLASS_8', 'CLASS_9', 'CLASS_10', 'CLASS_11', 'CLASS_12'].map((grade) => (
                <option key={grade} value={grade}>{grade.replace('CLASS_', 'Class ')}</option>
              ))}
            </select>
            <button className="teacher-button" type="submit" disabled={create.isPending}><Plus size={16} /> Create class</button>
          </form>
        </section>
        <section className="teacher-grid">
          {(classes.data ?? []).map((classRoom) => <ClassCard key={classRoom.id} classRoom={classRoom} />)}
          {!classes.isLoading && !(classes.data ?? []).length ? <div className="teacher-empty teacher-panel">No classes yet.</div> : null}
        </section>
      </div>
    </TeacherShell>
  );
}
