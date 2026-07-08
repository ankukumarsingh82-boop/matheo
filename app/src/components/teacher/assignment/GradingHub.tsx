import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import GradingResultCards from '../../grading/GradingResultCards';
import { DownloadGradingReportButton } from '../../grading/DownloadGradingReportButton';
import TeacherErrorState from '../TeacherErrorState';
import TeacherScrollFrame from '../TeacherScrollFrame';
import {
  fetchAssignmentGradingHub,
  fetchTeacherSubmissionGradingResult,
  releaseSubmissionGrades,
  releaseSubmissionGradesBulk,
  regradeSubmission,
} from '../../../lib/queries';
import { openFileUrl } from '../../../lib/utils';
import { downloadAllStudentReports } from '../../../reports/downloadReports';
import { toCandidateMarkResult } from '../../../reports/gradingReportAdapter';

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

  const selected = useMemo(
    () => hub.data?.submissions.find((row) => row.id === selectedId) ?? hub.data?.submissions[0] ?? null,
    [hub.data?.submissions, selectedId],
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

  const regrade = useMutation({
    mutationFn: (submissionId: string) => regradeSubmission(classId, assignmentId, submissionId),
    onSuccess: invalidate,
  });

  const pendingRelease = (hub.data?.submissions ?? []).filter(
    (row) => row.gradingStatus === 'COMPLETED' && !row.releasedToStudentAt,
  );

  const completedSubmissions = (hub.data?.submissions ?? []).filter(
    (row) => row.gradingStatus === 'COMPLETED' && row.hasFullReport,
  );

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
        <div className="grading-hub__report-actions">
          {completedSubmissions.length > 1 ? (
            <button className="teacher-button teacher-button--ghost" onClick={() => void handleDownloadAll()} type="button">
              <Download size={14} />
              Download all graded PDFs
            </button>
          ) : null}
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
        </div>
      </header>

      <div className="grading-hub__layout">
        <section className="grading-hub__grid">
          <table className="teacher-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Score</th>
                <th>Grading</th>
                <th>Files</th>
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
                  <td>{row.answerCopyCount ?? row.answerCopies?.length ?? 0}</td>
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
              <div className="grading-hub__actions grading-hub__report-actions">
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
                {detail.data?.report ? (
                  <DownloadGradingReportButton
                    result={detail.data}
                    studentId={detail.data.student.id}
                    studentName={detail.data.student.name}
                  />
                ) : null}
              </div>
            </header>

            {detail.isLoading ? (
              <p className="teacher-muted">Loading grading detail…</p>
            ) : null}

            {detail.data?.gradingStatus === 'FAILED' ? (
              <p className="teacher-muted">
                Grading failed{detail.data.gradingError ? `: ${detail.data.gradingError}` : '.'}
              </p>
            ) : null}

            {(detail.data?.answerCopies ?? selected.answerCopies ?? []).length ? (
              <section className="grading-hub__attachments">
                <h3>Submitted work</h3>
                {(detail.data?.answerCopies ?? selected.answerCopies ?? []).map((copy) => (
                  <div className="grading-hub__attachment" key={copy.id}>
                    <div>
                      <strong>{copy.fileName ?? copy.kind}</strong>
                      {copy.ocrText ? <p className="teacher-muted">{copy.ocrText}</p> : null}
                    </div>
                    {copy.fileUrl ? (
                      <button
                        className="teacher-action-chip"
                        onClick={() => void openFileUrl(copy.fileUrl, {
                          filename: copy.fileName ?? 'submission',
                          download: true,
                        })}
                        type="button"
                      >
                        Open
                      </button>
                    ) : null}
                  </div>
                ))}
              </section>
            ) : null}

            {detail.data?.briefReport ? (
              <pre className="grading-hub__brief">{detail.data.briefReport}</pre>
            ) : selected.briefReport ? (
              <pre className="grading-hub__brief">{selected.briefReport}</pre>
            ) : (
              <p className="teacher-muted">Brief report will appear after AI grading completes.</p>
            )}

            {detail.data?.report ? (
              <section className="grading-hub__full-report">
                <h3>Graded copy</h3>
                <GradingResultCards
                  report={detail.data.report}
                  teacherNote={detail.data.teacherNote}
                />
              </section>
            ) : null}
          </section>
        ) : null}
      </div>
    </TeacherScrollFrame>
  );
}
