import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileText, Users } from 'lucide-react';
import { DownloadGradingReportButton } from '../../grading/DownloadGradingReportButton';
import TeacherGradingOverview from '../../grading/TeacherGradingOverview';
import TeacherGradingQuestionCards from '../../grading/TeacherGradingQuestionCards';
import type { GradingSummary } from '../../../types/grading';
import TeacherErrorState from '../TeacherErrorState';
import TeacherShell from '../TeacherShell';
import {
  fetchAssignmentGradingHub,
  fetchTeacherSubmissionGradingResult,
  releaseSubmissionGrades,
  releaseSubmissionGradesBulk,
} from '../../../lib/queries';
import { openFileUrl } from '../../../lib/utils';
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
    () => submissions.find((row) => row.id === selectedId) ?? submissions[0] ?? null,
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
  const selectedReview = selected ? reviewMeta(selected) : null;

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

        <div className="grading-hub__workspace">
          <aside className="grading-hub__roster teacher-panel">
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
          </aside>

          <section className="grading-hub__detail teacher-panel">
            {!selected ? (
              <div className="grading-hub__empty-detail teacher-empty">
                Select a submission from the list to review grading.
              </div>
            ) : (
              <>
                <header className="grading-hub__detail-head">
                  <div className="grading-hub__detail-intro">
                    <span className="grading-hub__detail-eyebrow">Reviewing</span>
                    <h2>{selected.student.name}</h2>
                    <div className="grading-hub__detail-pills">
                      <span className={`teacher-status-pill ${gradingStatusTone(selected.gradingStatus)}`}>
                        {formatGradingStatus(selected.gradingStatus)}
                      </span>
                      {selectedReview ? (
                        <span className={`teacher-status-pill ${selectedReview.tone}`}>
                          {selectedReview.label}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="grading-hub__toolbar">
                    {selected.gradingStatus === 'COMPLETED' && !selected.releasedToStudentAt ? (
                      <button
                        className="teacher-button"
                        disabled={release.isPending}
                        onClick={() => release.mutate(selected.id)}
                        type="button"
                      >
                        <CheckCircle2 size={14} />
                        Approve & release
                      </button>
                    ) : null}
                    {detail.data?.report ? (
                      <DownloadGradingReportButton
                        label="Download PDF"
                        result={detail.data}
                        studentId={detail.data.student.id}
                        studentName={detail.data.student.name}
                        variant="outline"
                      />
                    ) : null}
                  </div>
                </header>

                {detail.isLoading ? (
                  <div className="grading-hub__loading teacher-empty">Loading grading detail…</div>
                ) : null}

                {detail.data?.gradingStatus === 'FAILED' ? (
                  <div className="grading-hub__alert grading-hub__alert--error">
                    Grading failed{detail.data.gradingError ? `: ${detail.data.gradingError}` : '.'}
                  </div>
                ) : null}

                {(detail.data?.answerCopies ?? selected.answerCopies ?? []).length ? (
                  <section className="grading-hub__section">
                    <div className="grading-hub__section-head">
                      <h3>
                        <FileText size={15} />
                        Submitted work
                      </h3>
                    </div>
                    <div className="grading-hub__attachments">
                      {(detail.data?.answerCopies ?? selected.answerCopies ?? []).map((copy) => (
                        <div className="grading-hub__attachment" key={copy.id}>
                          <div className="grading-hub__attachment-copy">
                            <strong>{copy.fileName ?? copy.kind}</strong>
                            <span className="teacher-muted">Submitted answer sheet</span>
                          </div>
                          {copy.fileUrl ? (
                            <button
                              className="teacher-button teacher-button--ghost"
                              onClick={() => void openFileUrl(copy.fileUrl, {
                                filename: copy.fileName ?? 'submission',
                              })}
                              type="button"
                            >
                              Open file
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                {detail.data?.gradingSummary ? (
                  <section className="grading-hub__section">
                    <div className="grading-hub__section-head">
                      <h3>Grading overview</h3>
                      <p className="teacher-muted">Strengths, gaps, and where marks were lost.</p>
                    </div>
                    <TeacherGradingOverview summary={detail.data.gradingSummary as GradingSummary} />
                  </section>
                ) : selected.gradingStatus === 'COMPLETED' ? (
                  <div className="grading-hub__alert">
                    Grading is complete. Per-question detail is shown below when available.
                  </div>
                ) : (
                  <div className="grading-hub__alert">
                    Grading overview will appear after AI grading completes.
                  </div>
                )}

                {detail.data?.report?.items?.length ? (
                  <section className="grading-hub__section">
                    <TeacherGradingQuestionCards items={detail.data.report.items} />
                  </section>
                ) : null}

                {detail.data?.teacherNote ? (
                  <section className="grading-hub__section">
                    <div className="teacher-grading-overview__note">
                      <strong>Teacher note</strong>
                      <p>{detail.data.teacherNote}</p>
                    </div>
                  </section>
                ) : null}
              </>
            )}
          </section>
        </div>
      </div>
    </TeacherShell>
  );
}
