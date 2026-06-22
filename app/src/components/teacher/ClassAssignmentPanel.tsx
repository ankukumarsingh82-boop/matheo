import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { CheckCircle2, Lock, Send } from 'lucide-react';
import {
  closeClassAssignment,
  createClassAssignment,
  fetchClassAssignments,
  publishClassAssignment,
} from '../../lib/queries';

export default function ClassAssignmentPanel({ classId }: { classId: string }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [totalMarks, setTotalMarks] = useState('');
  const assignments = useQuery({ queryKey: ['class-assignments', classId], queryFn: () => fetchClassAssignments(classId) });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['class-assignments', classId] });
  const create = useMutation({
    mutationFn: () => createClassAssignment(classId, { title, instructions, totalMarks: totalMarks ? Number(totalMarks) : undefined }),
    onSuccess: async () => {
      setTitle('');
      setInstructions('');
      setTotalMarks('');
      await invalidate();
    },
  });
  const publish = useMutation({ mutationFn: (assignmentId: string) => publishClassAssignment(classId, assignmentId), onSuccess: invalidate });
  const close = useMutation({ mutationFn: (assignmentId: string) => closeClassAssignment(classId, assignmentId), onSuccess: invalidate });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !instructions.trim()) return;
    create.mutate();
  };

  return (
    <div className="teacher-two">
      <section className="teacher-panel">
        <h2>Publish Homework</h2>
        <form className="teacher-form" onSubmit={submit} style={{ marginTop: 14 }}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Assignment title" />
          <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Instructions or problem set" />
          <input value={totalMarks} onChange={(e) => setTotalMarks(e.target.value)} placeholder="Total marks" type="number" min="0" />
          <button className="teacher-button" type="submit" disabled={create.isPending}><Send size={16} /> Save draft</button>
        </form>
      </section>
      <section className="teacher-panel teacher-stack">
        <h2>Assignments</h2>
        {(assignments.data ?? []).length ? (assignments.data ?? []).map((assignment) => (
          <div className="teacher-row" key={assignment.id}>
            <div>
              <strong>{assignment.title}</strong>
              <div className="teacher-muted">{assignment.status} · {assignment.totalMarks ?? 0} marks</div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {assignment.status === 'DRAFT' ? (
                <button className="teacher-button secondary" onClick={() => publish.mutate(assignment.id)} type="button"><CheckCircle2 size={16} /> Publish</button>
              ) : null}
              {assignment.status !== 'CLOSED' ? (
                <button className="teacher-button ghost" onClick={() => close.mutate(assignment.id)} type="button"><Lock size={16} /> Close</button>
              ) : null}
            </div>
          </div>
        )) : <div className="teacher-empty">No homework yet.</div>}
      </section>
    </div>
  );
}
