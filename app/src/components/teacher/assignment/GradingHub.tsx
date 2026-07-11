import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, Users } from 'lucide-react';
import TeacherErrorState from '../TeacherErrorState';
import TeacherShell from '../TeacherShell';
import GradingReviewModal from './GradingReviewModal';
import {
  fetchAssignmentGradingHub,
  fetchTeacherSubmissionGradingResult,
  releaseSubmissionGrades,
  releaseSubmissionGradesBulk,
} from '../../../lib/queries';
import { downloadAllStudentReports } from '../../../reports/downloadReports';
import { toCandidateMarkResult } from '../../../reports/gradingReportAdapter';

type GradingHubProps = {
  classId: string;
  assignmentId: string;
};

type HubSubmission = NonNullable<
  Awaited<ReturnType<typeof fetchAssignmentGradingHub>>['submissions'][number]
>;

function gradingStatusTone(status: string): 'success' | 'warning' | 'muted' {
  if (status === 'COMPLETED') return 'success';
  if (status === 'FAILED') return 'warning';
  return 'muted';
}

function reviewMeta(row: HubSubmission): { label: string; tone: 'success' | 'warning' | 'muted' } {
  if (row.releasedToStudentAt) return { label: 'Released', tone: 'success' };
  if (row.needsReview) return { label: 'Needs review', tone: 'warning' };
  if (row.gradingStatus === 'COMPLETED') return { label: 'Ready to release', tone: 'muted' };
  if (row.gradingStatus === 'FAILED') return { label: 'Grading failed', tone: 'warning' };
  return { label: 'Awaiting grading', tone: 'muted' };
}

function formatGradingStatus(status: string): string {
  return status
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export default function GradingHub({ classId, assignmentId }: GradingHubProps) {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const hub = useQuery({
    queryKey: ['assignment-grading-hub', classId, assignmentId],
    queryFn: () => fetchAssignmentGradingHub(classId, assignmentId),
    refetchInterval: 15_000,
  });

  const submissions = hub.data?.submissions ?? [];

  const selected = useMemo(
    () => submissions.find((row) => row.id === selectedId) ?? null,
    [submissions, selectedId],
  );

  const detail = useQuery({
    queryKey: ['teacher-submission-grading-result', classId, assignmentId, selected?.id],
    queryFn: () => fetchTeacherSubmissionGradingResult(classId, assignmentId, selected!.id),
    enabled: Boolean(selected?.id),
  });

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['assignment-grading-hub', classId, assignmentId] });
    await qc.invalidateQueries({ queryKey: ['assignment-submissions', classId, assignmentId] });
    if (selected?.id) {
      await qc.invalidateQueries({
        queryKey: ['teacher-submission-grading-result', classId, assignmentId, selected.id],
      });
    }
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

  const pendingRelease = submissions.filter(
    (row) => row.gradingStatus === 'COMPLETED' && !row.releasedToStudentAt,
  );

  const completedSubmissions = submissions.filter(
    (row) => row.gradingStatus === 'COMPLETED' && row.hasFullReport,
  );

  const submittedCount = submissions.filter((row) => row.status !== 'NOT_STARTED').length;
  const gradedCount = submissions.filter((row) => row.gradingStatus === 'COMPLETED').length;
  const scored = submissions.filter((row) => row.marksScored != null && row.maxMarks);
  const classAverage = scored.length
    ? Math.round(
        scored.reduce((sum, row) => sum + ((row.marksScored ?? 0) / (row.maxMarks ?? 1)) * 100, 0)
          / scored.length,
      )
    : null;

  const handleDownloadAll = async () => {
    const results = [];
    for (const row of completedSubmissions) {
      const report = await fetchTeacherSubmissionGradingResult(classId, assignmentId, row.id);
      const candidate = toCandidateMarkResult(report, row.student.name, row.student.id);
      if (candidate) results.push(candidate);
    }
    if (!results.length) return;
    await downloadAllStudentReports(results, hub.data?.assignment.title ?? 'Homework');
  };

  if (hub.error) {
    return (
      <TeacherShell backLabel="Back to class" backTo={`/app/teacher/classes/${classId}`} title="Grading hub">
        <TeacherErrorState
          error={hub.error}
          title="Grading hub could not load"
          action={{ label: 'Try again', onClick: () => void hub.refetch() }}
        />
      </TeacherShell>
    );
  }

  const assignment = hub.data?.assignment;

  return (
    <TeacherShell
      backLabel="Back to class"
      backTo={`/app/teacher/classes/${classId}`}
      title={assignment?.title ?? 'Grading hub'}
    >
      <div className="teacher-stack teacher-page-stack grading-hub">
        <header className="grading-hub__hero">
          <div className="grading-hub__hero-copy">
            <p className="teacher-picker-hero__eyebrow">AI grading hub</p>
            <h1>{assignment?.title ?? 'Assignment grading'}</h1>
            <p className="teacher-muted">
              {assignment?.totalMarks ?? '—'} marks · Auto-release{' '}
              {assignment?.autoReleaseGrades ? 'on' : 'off'}
            </p>
          </div>
          <div className="grading-hub__hero-actions">
            {completedSubmissions.length > 1 ? (
              <button
                className="teacher-button teacher-button--ghost"
                onClick={() => void handleDownloadAll()}
                type="button"
              >
                <Download size={14} />
                Download all PDFs
              </button>
            ) : null}
            {pendingRelease.length ? (
              <button
                className="teacher-button"
                disabled={releaseBulk.isPending}
                onClick={() => releaseBulk.mutate(pendingRelease.map((row) => row.id))}
                type="button"
              >
                <CheckCircle2 size={14} />
                Approve & release all ({pendingRelease.length})
              </button>
            ) : null}
          </div>
        </header>

        <div className="teacher-summary-grid grading-hub__stats">
          <div className="teacher-summary-card">
            <div className="teacher-summary-card__label">Submissions</div>
            <div className="teacher-summary-card__value">
              {submittedCount} / {submissions.length || '—'}
            </div>
          </div>
          <div className="teacher-summary-card">
            <div className="teacher-summary-card__label">Graded</div>
            <div className="teacher-summary-card__value">{gradedCount}</div>
          </div>
          <div className="teacher-summary-card">
            <div className="teacher-summary-card__label">Pending release</div>
            <div className="teacher-summary-card__value">{pendingRelease.length}</div>
          </div>
          <div className="teacher-summary-card">
            <div className="teacher-summary-card__label">Class average</div>
            <div className="teacher-summary-card__value">
              {classAverage !== null ? `${classAverage}%` : '—'}
            </div>
          </div>
        </div>

        <section className="grading-hub__roster teacher-panel">
          <div className="grading-hub__section-head">
            <div>
              <h2>
                <Users size={16} />
                Submissions
              </h2>
              <p className="teacher-muted">Select a student to review AI grading.</p>
            </div>
          </div>

          {hub.isLoading ? (
            <div className="teacher-empty">Loading submissions…</div>
          ) : submissions.length ? (
            <div className="teacher-table-wrap grading-hub__table-wrap">
              <table className="teacher-table teacher-table--compact grading-hub__table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Score</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {submissions.map((row) => {
                    const review = reviewMeta(row);
                    return (
                      <tr
                        className={selected?.id === row.id ? 'is-selected' : undefined}
                        key={row.id}
                        onClick={() => setSelectedId(row.id)}
                      >
                        <td className="teacher-table__cell">
                          <div className="teacher-table__title">{row.student.name}</div>
                          <div className="teacher-table__meta">{row.student.email}</div>
                        </td>
                        <td>
                          {row.marksScored != null
                            ? `${row.marksScored}/${row.maxMarks ?? assignment?.totalMarks ?? '—'}`
                            : '—'}
                        </td>
                        <td>
                          <div className="grading-hub__row-status">
                            <span className={`teacher-status-pill ${gradingStatusTone(row.gradingStatus)}`}>
                              {formatGradingStatus(row.gradingStatus)}
                            </span>
                            <span className={`teacher-status-pill ${review.tone}`}>{review.label}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="teacher-empty">No submissions yet.</div>
          )}
        </section>

        {selected ? (
          <GradingReviewModal
            selected={selected}
            reviewMeta={reviewMeta(selected)}
            detail={detail.data}
            detailLoading={detail.isLoading}
            releasePending={release.isPending}
            formatGradingStatus={formatGradingStatus}
            gradingStatusTone={gradingStatusTone}
            onClose={() => setSelectedId(null)}
            onRelease={(submissionId) => release.mutate(submissionId)}
          />
        ) : null}
      </div>
    </TeacherShell>
  );
}
