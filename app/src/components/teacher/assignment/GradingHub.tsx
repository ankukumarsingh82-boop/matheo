import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import MathText from '../../MathText';
import TeacherErrorState from '../TeacherErrorState';
import TeacherScrollFrame from '../TeacherScrollFrame';
import {
  fetchAssignmentGradingHub,
  releaseSubmissionGrades,
  releaseSubmissionGradesBulk,
  regradeSubmission,
} from '../../../lib/queries';

type GradingHubProps = {
  classId: string;
  assignmentId: string;
};

export default function GradingHub({ classId, assignmentId }: GradingHubProps) {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const hub = useQuery({
    queryKey: ['assignment-grading-hub', classId, assignmentId],
    queryFn: () => fetchAssignmentGradingHub(classId, assignmentId),
    refetchInterval: 15_000,
  });

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['assignment-grading-hub', classId, assignmentId] });
    await qc.invalidateQueries({ queryKey: ['assignment-submissions', classId, assignmentId] });
  };

  const release = useMutation({
    mutationFn: (submissionId: string) => releaseSubmissionGrades(classId, assignmentId, submissionId),
    onSuccess: invalidate,
  });

  const releaseBulk = useMutation({
    mutationFn: (submissionIds: string[]) =>
      releaseSubmissionGradesBulk(classId, assignmentId, submissionIds),
    onSuccess: invalidate,
  });

  const regrade = useMutation({
    mutationFn: (submissionId: string) => regradeSubmission(classId, assignmentId, submissionId),
    onSuccess: invalidate,
  });

  const selected = useMemo(
    () => hub.data?.submissions.find((row) => row.id === selectedId) ?? hub.data?.submissions[0] ?? null,
    [hub.data?.submissions, selectedId],
  );

  const pendingRelease = (hub.data?.submissions ?? []).filter(
    (row) => row.gradingStatus === 'COMPLETED' && !row.releasedToStudentAt,
  );

  if (hub.error) {
    return (
      <TeacherErrorState
        error={hub.error}
        title="Grading hub could not load"
        action={{ label: 'Try again', onClick: () => void hub.refetch() }}
      />
    );
  }

  return (
    <TeacherScrollFrame>
      <header className="grading-hub__header">
        <div>
          <Link className="teacher-inline-link" to={`/app/teacher/classes/${classId}`}>
            ← Back to class
          </Link>
          <h1>{hub.data?.assignment.title ?? 'Assignment grading'}</h1>
          <p className="teacher-muted">
            {hub.data?.assignment.totalMarks ?? '—'} marks · Auto-release{' '}
            {hub.data?.assignment.autoReleaseGrades ? 'on' : 'off'}
          </p>
        </div>
        {pendingRelease.length ? (
          <button
            className="teacher-button"
            disabled={releaseBulk.isPending}
            onClick={() => releaseBulk.mutate(pendingRelease.map((row) => row.id))}
            type="button"
          >
            Approve & release all ({pendingRelease.length})
          </button>
        ) : null}
      </header>

      <div className="grading-hub__layout">
        <section className="grading-hub__grid">
          <table className="teacher-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Score</th>
                <th>Grading</th>
                <th>Review</th>
              </tr>
            </thead>
            <tbody>
              {(hub.data?.submissions ?? []).map((row) => (
                <tr
                  className={selected?.id === row.id ? 'is-selected' : undefined}
                  key={row.id}
                  onClick={() => setSelectedId(row.id)}
                >
                  <td>{row.student.name}</td>
                  <td>
                    {row.marksScored != null
                      ? `${row.marksScored}/${row.maxMarks ?? hub.data?.assignment.totalMarks ?? '—'}`
                      : '—'}
                  </td>
                  <td>{row.gradingStatus}</td>
                  <td>{row.releasedToStudentAt ? 'Released' : row.needsReview ? 'Needs review' : 'Pending'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {selected ? (
          <section className="grading-hub__detail">
            <header>
              <h2>{selected.student.name}</h2>
              <div className="grading-hub__actions">
                {selected.gradingStatus === 'COMPLETED' && !selected.releasedToStudentAt ? (
                  <button
                    className="teacher-button"
                    disabled={release.isPending}
                    onClick={() => release.mutate(selected.id)}
                    type="button"
                  >
                    Approve & release
                  </button>
                ) : null}
                <button
                  className="teacher-button teacher-button--ghost"
                  disabled={regrade.isPending}
                  onClick={() => regrade.mutate(selected.id)}
                  type="button"
                >
                  Regrade
                </button>
              </div>
            </header>

            {selected.briefReport ? (
              <pre className="grading-hub__brief">{selected.briefReport}</pre>
            ) : (
              <p className="teacher-muted">Brief report will appear after AI grading completes.</p>
            )}

            {selected.questionGrades?.length ? (
              <details className="grading-hub__questions">
                <summary>Per-question detail</summary>
                {selected.questionGrades.map((grade) => (
                  <article className="grading-hub__question" key={grade.id}>
                    <div className="grading-hub__question-head">
                      <strong>Q{grade.questionNumber}</strong>
                      <span>
                        {grade.awardedMarks ?? '—'}/{grade.maxMarks}
                      </span>
                    </div>
                    <MathText text={grade.prompt} />
                  </article>
                ))}
              </details>
            ) : null}
          </section>
        ) : null}
      </div>
    </TeacherScrollFrame>
  );
}
