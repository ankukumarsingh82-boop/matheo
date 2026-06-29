import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { CheckCircle2, Lock, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import TeacherErrorState from './TeacherErrorState';
import {
  closeClassAssignment,
  createClassAssignment,
  fetchAssignmentSubmissions,
  fetchClassAssignments,
  publishClassAssignment,
} from '../../lib/queries';

export default function ClassAssignmentPanel({ classId }: { classId: string }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [totalMarks, setTotalMarks] = useState('');
  const assignments = useQuery({ queryKey: ['class-assignments', classId], queryFn: () => fetchClassAssignments(classId) });
  const submissionQueries = useQueries({
    queries: (assignments.data ?? []).map((assignment) => ({
      queryKey: ['assignment-submissions', classId, assignment.id],
      queryFn: () => fetchAssignmentSubmissions(classId, assignment.id),
      enabled: assignments.isSuccess,
    })),
  });
  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['class-assignments', classId] });
    await qc.invalidateQueries({ queryKey: ['teacher-class', classId] });
  };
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

  if (assignments.error) {
    return <TeacherErrorState error={assignments.error} title="Homework could not load" action={{ label: 'Try again', onClick: () => void assignments.refetch() }} />;
  }

  const submissionError = submissionQueries.find((query) => query.error)?.error;
  if (submissionError) {
    return <TeacherErrorState error={submissionError} title="Submission summaries could not load" />;
  }

  const rows = (assignments.data ?? []).map((assignment, index) => {
    const submissions = submissionQueries[index]?.data ?? [];
    const submitted = submissions.filter((item) => item.status !== 'NOT_STARTED').length;
    const pending = Math.max(submissions.length - submitted, 0);
    const graded = submissions.filter((item) => item.status === 'GRADED' || item.status === 'RETURNED').length;
    const scored = submissions.filter((item) => item.marksScored !== null && item.maxMarks);
    const average = scored.length
      ? Math.round(scored.reduce((sum, item) => sum + (((item.marksScored ?? 0) / (item.maxMarks ?? 1)) * 100), 0) / scored.length)
      : null;
    return {
      assignment,
      submissions,
      submitted,
      pending,
      graded,
      average,
    };
  });

  const draftCount = rows.filter((item) => item.assignment.status === 'DRAFT').length;
  const publishedCount = rows.filter((item) => item.assignment.status === 'PUBLISHED').length;
  const closedCount = rows.filter((item) => item.assignment.status === 'CLOSED').length;
  const totalPending = rows.reduce((sum, item) => sum + item.pending, 0);

  return (
    <div className="teacher-stack">
      <div className="teacher-metric-grid">
        <div className="teacher-metric-card tone-warning"><div className="teacher-metric-card__label">Pending</div><div className="teacher-metric-card__value">{totalPending}</div></div>
        <div className="teacher-metric-card tone-primary"><div className="teacher-metric-card__label">Drafts</div><div className="teacher-metric-card__value">{draftCount}</div></div>
        <div className="teacher-metric-card tone-success"><div className="teacher-metric-card__label">Live</div><div className="teacher-metric-card__value">{publishedCount}</div></div>
        <div className="teacher-metric-card tone-neutral"><div className="teacher-metric-card__label">Closed</div><div className="teacher-metric-card__value">{closedCount}</div></div>
      </div>

      <div className="teacher-command-grid teacher-command-grid--wide">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Assignment tracker</h2>
            </div>
            <Link className="teacher-button ghost" to="/app/teacher/homework">All homework</Link>
          </div>
          {publish.error ? <TeacherErrorState error={publish.error} title="Could not publish assignment" /> : null}
          {close.error ? <TeacherErrorState error={close.error} title="Could not close assignment" /> : null}
          {rows.length ? (
            <div className="teacher-table-wrap">
              <table className="teacher-table">
                <thead>
                  <tr>
                    <th>Assignment</th>
                    <th>Status</th>
                    <th>Due</th>
                    <th>Submitted</th>
                    <th>Pending</th>
                    <th>Graded</th>
                    <th>Avg</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.assignment.id}>
                      <td>
                        <div className="teacher-table__title">{row.assignment.title}</div>
                        <div className="teacher-table__meta">{row.assignment.totalMarks ?? 0} marks</div>
                      </td>
                      <td>
                        <span className={`teacher-status-pill ${statusTone(row.assignment.status)}`}>{shortAssignmentStatus(row.assignment.status)}</span>
                      </td>
                      <td>{row.assignment.dueAt ? new Date(row.assignment.dueAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}</td>
                      <td>{row.submitted}</td>
                      <td>{row.pending}</td>
                      <td>{row.graded}</td>
                      <td>{row.average !== null ? `${row.average}%` : '—'}</td>
                      <td>
                        <div className="teacher-table__actions">
                          {row.assignment.status === 'DRAFT' ? (
                            <button className="teacher-button secondary" onClick={() => publish.mutate(row.assignment.id)} type="button">
                              <CheckCircle2 size={15} /> Publish
                            </button>
                          ) : null}
                          {row.assignment.status !== 'CLOSED' ? (
                            <button className="teacher-button ghost" onClick={() => close.mutate(row.assignment.id)} type="button">
                              <Lock size={15} /> Close
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="teacher-empty">No homework has been created for this class yet.</div>}
        </section>

        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>New homework</h2>
              </div>
            </div>
            <form className="teacher-form" onSubmit={submit}>
              <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Assignment title" />
              <textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="Instructions or worksheet text" />
              <input value={totalMarks} onChange={(event) => setTotalMarks(event.target.value)} placeholder="Total marks" type="number" min="0" />
              <button className="teacher-button" type="submit" disabled={create.isPending}>
                <Send size={16} /> Save draft
              </button>
            </form>
            {create.error ? <TeacherErrorState error={create.error} title="Could not create assignment" /> : null}
          </section>

          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Submission activity</h2>
              </div>
            </div>
            {rows.flatMap((item) =>
              item.submissions
                .filter((submission) => submission.status !== 'NOT_STARTED')
                .slice(0, 2)
                .map((submission) => ({
                  assignmentTitle: item.assignment.title,
                  studentName: submission.student.name,
                  status: submission.status,
                })),
            ).slice(0, 8).map((item) => (
              <div className="teacher-feed-item" key={`${item.assignmentTitle}-${item.studentName}-${item.status}`}>
                <div className="teacher-feed-item__icon success"><Send size={16} /></div>
                <div className="teacher-stack" style={{ gap: 2 }}>
                  <strong className="teacher-truncate">{item.studentName}</strong>
                  <div className="teacher-muted teacher-wrap">{item.status} • {item.assignmentTitle}</div>
                </div>
              </div>
            ))}
            {!rows.some((item) => item.submissions.some((submission) => submission.status !== 'NOT_STARTED')) ? (
              <div className="teacher-empty">Submission activity will appear after students start turning in work.</div>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}

function statusTone(status: string) {
  if (status === 'PUBLISHED') return 'success';
  if (status === 'DRAFT') return 'warning';
  return 'muted';
}

function shortAssignmentStatus(status: string) {
  if (status === 'PUBLISHED') return 'Live';
  if (status === 'DRAFT') return 'Draft';
  if (status === 'CLOSED') return 'Closed';
  return status;
}
