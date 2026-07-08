import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { CheckCircle2, Lock, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import TeacherErrorState from './TeacherErrorState';
import TeacherScrollFrame from './TeacherScrollFrame';
import {
  closeClassAssignment,
  createClassAssignment,
  fetchAssignmentSubmissions,
  fetchClassAssignments,
  gradeClassSubmission,
  publishClassAssignment,
} from '../../lib/queries';
import { openFileUrl } from '../../lib/utils';

export default function ClassAssignmentPanel({ classId }: { classId: string }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [totalMarks, setTotalMarks] = useState('');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, { marks: string; note: string }>>({});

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
    await qc.invalidateQueries({ queryKey: ['assignment-submissions', classId] });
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
  const grade = useMutation({
    mutationFn: ({
      assignmentId,
      submissionId,
      body,
    }: {
      assignmentId: string;
      submissionId: string;
      body: { marksScored?: number | null; maxMarks?: number | null; teacherNote?: string | null };
    }) => gradeClassSubmission(classId, assignmentId, submissionId, body),
    onSuccess: invalidate,
  });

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
    const pending = submissions.filter((item) => item.status === 'SUBMITTED').length;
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

  const selectedAssignment = rows.find((row) => row.assignment.id === selectedAssignmentId)
    ?? rows.find((row) => row.pending > 0)
    ?? rows[0]
    ?? null;
  const submissionRows = selectedAssignment?.submissions.filter((item) => item.status !== 'NOT_STARTED') ?? [];

  const draftCount = rows.filter((item) => item.assignment.status === 'DRAFT').length;
  const publishedCount = rows.filter((item) => item.assignment.status === 'PUBLISHED').length;
  const closedCount = rows.filter((item) => item.assignment.status === 'CLOSED').length;
  const totalPending = rows.reduce((sum, item) => sum + item.pending, 0);
  const recentActivity = rows
    .flatMap((item) => item.submissions
      .filter((submission) => submission.status !== 'NOT_STARTED')
      .map((submission) => ({
        assignmentId: item.assignment.id,
        assignmentTitle: item.assignment.title,
        studentName: submission.student.name,
        status: submission.status,
      })))
    .slice(0, 8);

  const statusMix = [
    { label: 'Pending review', value: totalPending },
    { label: 'Drafts', value: draftCount },
    { label: 'Live', value: publishedCount },
    { label: 'Closed', value: closedCount },
  ];

  return (
    <div className="teacher-stack">
      <div className="teacher-summary-grid">
        {statusMix.map((item) => (
          <div className="teacher-summary-card" key={item.label}>
            <div className="teacher-summary-card__label">{item.label}</div>
            <div className="teacher-summary-card__value">{item.value}</div>
          </div>
        ))}
      </div>

      <div className="teacher-command-grid teacher-command-grid--wide">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Assignments</h2>
            </div>
            <Link className="teacher-button ghost" to="/app/teacher/homework">All homework</Link>
          </div>
          {publish.error ? <TeacherErrorState error={publish.error} title="Could not publish assignment" /> : null}
          {close.error ? <TeacherErrorState error={close.error} title="Could not close assignment" /> : null}
          {rows.length ? (
            <TeacherScrollFrame auto={rows.length <= 5} scrollbars="both" tone="table">
              <table className="teacher-table teacher-assignment-table">
                <thead>
                  <tr>
                    <th>Assignment</th>
                    <th>Status</th>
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
                      <td className="teacher-table__cell">
                        <div className="teacher-table__title">{row.assignment.title}</div>
                        <div className="teacher-table__meta teacher-truncate">{row.assignment.totalMarks ?? 0} marks</div>
                      </td>
                      <td><span className={`teacher-status-pill ${statusTone(row.assignment.status)}`}>{shortAssignmentStatus(row.assignment.status)}</span></td>
                      <td>{row.submitted}</td>
                      <td>{row.pending}</td>
                      <td>{row.graded}</td>
                      <td>{row.average !== null ? `${row.average}%` : '—'}</td>
                      <td>
                        <div className="teacher-action-group">
                          <button className="teacher-action-chip" onClick={() => setSelectedAssignmentId(row.assignment.id)} type="button">Review</button>
                          {row.assignment.status !== 'DRAFT' ? (
                            <Link
                              className="teacher-action-chip"
                              to={`/app/teacher/classes/${classId}/assignments/${row.assignment.id}/grading`}
                            >
                              AI grading
                            </Link>
                          ) : null}
                          {row.assignment.status === 'DRAFT' ? (
                            <button className="teacher-action-chip" onClick={() => publish.mutate(row.assignment.id)} type="button">
                              <CheckCircle2 size={14} /> Publish
                            </button>
                          ) : null}
                          {row.assignment.status !== 'CLOSED' ? (
                            <button className="teacher-action-chip" onClick={() => close.mutate(row.assignment.id)} type="button">
                              <Lock size={14} /> Close
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TeacherScrollFrame>
          ) : <div className="teacher-empty">No homework has been created for this class yet.</div>}

          <section className="teacher-subpanel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>{selectedAssignment ? `Submissions · ${selectedAssignment.assignment.title}` : 'Submissions'}</h2>
              </div>
            </div>
            {selectedAssignment && submissionRows.length ? (
              <TeacherScrollFrame auto={submissionRows.length <= 3} tone="list">
                <div className="teacher-analytics-list">
                  {submissionRows.map((submission) => {
                    const gradeDraft = gradeDrafts[submission.id] ?? {
                      marks: submission.marksScored?.toString() ?? '',
                      note: submission.teacherNote ?? '',
                    };

                    return (
                      <article className="teacher-analytics-row" key={submission.id}>
                        <div className="teacher-analytics-row__top">
                          <div className="teacher-stack" style={{ gap: 4 }}>
                            <strong className="teacher-truncate">{submission.student.name}</strong>
                            <div className="teacher-inline-summary">
                              <span className={`teacher-status-pill ${submission.status === 'GRADED' ? 'success' : 'warning'}`}>{submission.status}</span>
                              <span className="teacher-truncate">{submission.student.email}</span>
                            </div>
                          </div>
                          <span className="teacher-status-pill muted">{submission.marksScored ?? '—'} / {submission.maxMarks ?? selectedAssignment.assignment.totalMarks ?? '—'}</span>
                        </div>
                        {submission.answerCopies.length ? (
                          <div className="teacher-attachment-list">
                            {submission.answerCopies.map((copy) => (
                              <div className="teacher-attachment" key={copy.id}>
                                <div className="teacher-stack" style={{ gap: 2 }}>
                                  <strong className="teacher-truncate">{copy.fileName ?? copy.kind}</strong>
                                  <div className="teacher-muted teacher-wrap">{copy.ocrText ?? copy.textContent ?? 'Answer copy attached'}</div>
                                </div>
                                {copy.fileUrl ? (
                                  <button
                                    className="teacher-action-chip"
                                    onClick={() => void openFileUrl(copy.fileUrl, {
                                      filename: copy.fileName ?? 'submission',
                                    })}
                                    type="button"
                                  >
                                    Open
                                  </button>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        ) : null}
                        <div className="teacher-form teacher-form-grid">
                          <input
                            value={gradeDraft.marks}
                            onChange={(event) => setGradeDrafts((current) => ({ ...current, [submission.id]: { ...gradeDraft, marks: event.target.value } }))}
                            placeholder="Marks"
                            type="number"
                            min="0"
                          />
                          <input
                            value={gradeDraft.note}
                            onChange={(event) => setGradeDrafts((current) => ({ ...current, [submission.id]: { ...gradeDraft, note: event.target.value } }))}
                            placeholder="Teacher note"
                          />
                          <button
                            className="teacher-button"
                            disabled={grade.isPending}
                            onClick={() => grade.mutate({
                              assignmentId: selectedAssignment.assignment.id,
                              submissionId: submission.id,
                              body: {
                                marksScored: gradeDraft.marks ? Number(gradeDraft.marks) : null,
                                maxMarks: submission.maxMarks ?? selectedAssignment.assignment.totalMarks ?? null,
                                teacherNote: gradeDraft.note || null,
                              },
                            })}
                            type="button"
                          >
                            Grade
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </TeacherScrollFrame>
            ) : (
              <div className="teacher-empty">{selectedAssignment ? 'No submitted work for this assignment yet.' : 'Pick an assignment to review submissions.'}</div>
            )}
            {grade.error ? <TeacherErrorState error={grade.error} title="Could not grade submission" /> : null}
          </section>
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
              <textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="Instructions" />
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
                <h2>Recent activity</h2>
              </div>
            </div>
            {recentActivity.length ? (
              <TeacherScrollFrame auto={recentActivity.length <= 4} tone="list">
                <div className="teacher-stack">
                  {recentActivity.map((item) => (
                    <div className="teacher-feed-item" key={`${item.assignmentId}-${item.studentName}-${item.status}`}>
                      <div className="teacher-feed-item__icon success"><Send size={16} /></div>
                      <div className="teacher-stack" style={{ gap: 2 }}>
                        <strong className="teacher-truncate">{item.studentName}</strong>
                        <div className="teacher-muted teacher-truncate">{item.status} · {item.assignmentTitle}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </TeacherScrollFrame>
            ) : (
              <div className="teacher-empty">Submission activity will appear here.</div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function statusTone(status: string) {
  if (status === 'PUBLISHED' || status === 'GRADED') return 'success';
  if (status === 'DRAFT' || status === 'SUBMITTED') return 'warning';
  return 'muted';
}

function shortAssignmentStatus(status: string) {
  if (status === 'PUBLISHED') return 'Live';
  if (status === 'DRAFT') return 'Draft';
  if (status === 'CLOSED') return 'Closed';
  return status;
}
