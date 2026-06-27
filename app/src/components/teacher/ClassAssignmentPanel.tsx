import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { CheckCircle2, Lock, Send } from 'lucide-react';
import TeacherErrorState from './TeacherErrorState';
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

  const draftAssignments = (assignments.data ?? []).filter((assignment) => assignment.status === 'DRAFT');
  const publishedAssignments = (assignments.data ?? []).filter((assignment) => assignment.status === 'PUBLISHED');
  const closedAssignments = (assignments.data ?? []).filter((assignment) => assignment.status === 'CLOSED');

  return (
    <div className="teacher-stack">
      <div className="teacher-two">
        <section className="teacher-panel">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Homework publisher</div>
              <h2>Create a direct assignment</h2>
            </div>
          </div>
          <form className="teacher-form" onSubmit={submit} style={{ marginTop: 14 }}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Assignment title" />
            <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Instructions or problem set" />
            <input value={totalMarks} onChange={(e) => setTotalMarks(e.target.value)} placeholder="Total marks" type="number" min="0" />
            <button className="teacher-button" type="submit" disabled={create.isPending}><Send size={16} /> Save draft</button>
          </form>
          <p className="teacher-muted">
            Worksheet-based homework appears here too after you publish a worksheet draft from the Worksheets tab.
          </p>
          {create.isError ? <TeacherErrorState error={create.error} title="Homework creation failed" /> : null}
        </section>
        <section className="teacher-panel teacher-stack">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Status board</div>
              <h2>Homework pipeline</h2>
            </div>
          </div>
          <div className="teacher-kpi-strip">
            <AssignmentMetric label="Draft" value={draftAssignments.length} />
            <AssignmentMetric label="Published" value={publishedAssignments.length} />
            <AssignmentMetric label="Closed" value={closedAssignments.length} />
            <AssignmentMetric label="All" value={(assignments.data ?? []).length} />
          </div>
        </section>
      </div>

      {assignments.isError ? <TeacherErrorState error={assignments.error} title="Homework list could not load" /> : null}
      {publish.isError ? <TeacherErrorState error={publish.error} title="Homework publish failed" /> : null}
      {close.isError ? <TeacherErrorState error={close.error} title="Homework close failed" /> : null}

      <div className="teacher-three">
        <AssignmentColumn
          title="Draft"
          rows={draftAssignments}
          actionLabel="Publish"
          onAction={(assignmentId) => publish.mutate(assignmentId)}
          secondaryLabel="Close"
          onSecondaryAction={(assignmentId) => close.mutate(assignmentId)}
        />
        <AssignmentColumn
          title="Published"
          rows={publishedAssignments}
          actionLabel="Close"
          onAction={(assignmentId) => close.mutate(assignmentId)}
        />
        <AssignmentColumn
          title="Closed"
          rows={closedAssignments}
        />
      </div>
    </div>
  );
}

function AssignmentMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="teacher-metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function AssignmentColumn({
  title,
  rows,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
}: {
  title: string;
  rows: Array<{ id: string; title: string; totalMarks: number | null; dueAt: string | null; status: string; worksheetDraftId?: string | null }>;
  actionLabel?: string;
  onAction?: (assignmentId: string) => void;
  secondaryLabel?: string;
  onSecondaryAction?: (assignmentId: string) => void;
}) {
  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-panel-header">
        <div>
          <div className="teacher-eyebrow">{title}</div>
          <h2>{rows.length} item{rows.length === 1 ? '' : 's'}</h2>
        </div>
      </div>
      {rows.length ? rows.map((assignment) => (
        <div className="teacher-subpanel teacher-stack" key={assignment.id}>
          <div className="teacher-row teacher-row-wrap">
            <div>
              <strong>{assignment.title}</strong>
              <div className="teacher-muted">
                {assignment.totalMarks ?? 0} marks{assignment.worksheetDraftId ? ' · from worksheet' : ''}{assignment.dueAt ? ` · due ${new Date(assignment.dueAt).toLocaleDateString()}` : ''}
              </div>
            </div>
            <span className="teacher-chip subtle">{assignment.status}</span>
          </div>
          {(actionLabel && onAction) || (secondaryLabel && onSecondaryAction) ? (
            <div className="teacher-inline-actions">
              {actionLabel && onAction ? (
                <button className="teacher-button secondary" onClick={() => onAction(assignment.id)} type="button">
                  {actionLabel === 'Publish' ? <CheckCircle2 size={16} /> : <Lock size={16} />}
                  {actionLabel}
                </button>
              ) : null}
              {secondaryLabel && onSecondaryAction ? (
                <button className="teacher-button ghost" onClick={() => onSecondaryAction(assignment.id)} type="button">
                  <Lock size={16} />
                  {secondaryLabel}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      )) : <div className="teacher-empty">No {title.toLowerCase()} homework yet.</div>}
    </section>
  );
}
