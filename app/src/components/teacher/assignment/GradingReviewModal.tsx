import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, FileText } from 'lucide-react';
import { DownloadGradingReportButton } from '../../grading/DownloadGradingReportButton';
import TeacherGradingOverview from '../../grading/TeacherGradingOverview';
import TeacherGradingQuestionCards from '../../grading/TeacherGradingQuestionCards';
import type { GradingSummary } from '../../../types/grading';
import type { TeacherSubmissionGradingResult } from '../../../lib/queries';
import { openFileUrl } from '../../../lib/utils';

export type GradingReviewSubmission = {
  id: string;
  student: { id: string; name: string; email: string };
  gradingStatus: string;
  releasedToStudentAt: string | null;
  answerCopies?: Array<{
    id: string;
    kind: string;
    fileUrl: string | null;
    fileName: string | null;
  }>;
};

type ReviewMeta = { label: string; tone: 'success' | 'warning' | 'muted' };

type GradingReviewModalProps = {
  selected: GradingReviewSubmission;
  reviewMeta: ReviewMeta;
  detail: TeacherSubmissionGradingResult | undefined;
  detailLoading: boolean;
  releasePending: boolean;
  formatGradingStatus: (status: string) => string;
  gradingStatusTone: (status: string) => 'success' | 'warning' | 'muted';
  onClose: () => void;
  onRelease: (submissionId: string) => void;
};

export default function GradingReviewModal({
  selected,
  reviewMeta,
  detail,
  detailLoading,
  releasePending,
  formatGradingStatus,
  gradingStatusTone,
  onClose,
  onRelease,
}: GradingReviewModalProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const answerCopies = detail?.answerCopies ?? selected.answerCopies ?? [];

  return createPortal(
    <div className="teacher-modal-backdrop" onClick={onClose} role="presentation">
      <div
        aria-labelledby="grading-review-title"
        aria-modal="true"
        className="teacher-modal teacher-modal--wide grading-hub__review-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="teacher-modal__header grading-hub__detail-head">
          <div className="grading-hub__detail-intro">
            <span className="grading-hub__detail-eyebrow">Reviewing</span>
            <h2 id="grading-review-title">{selected.student.name}</h2>
            <div className="grading-hub__detail-pills">
              <span className={`teacher-status-pill ${gradingStatusTone(selected.gradingStatus)}`}>
                {formatGradingStatus(selected.gradingStatus)}
              </span>
              <span className={`teacher-status-pill ${reviewMeta.tone}`}>{reviewMeta.label}</span>
            </div>
          </div>

          <div className="grading-hub__toolbar">
            {selected.gradingStatus === 'COMPLETED' && !selected.releasedToStudentAt ? (
              <button
                className="teacher-button"
                disabled={releasePending}
                onClick={() => onRelease(selected.id)}
                type="button"
              >
                <CheckCircle2 size={14} />
                Approve & release
              </button>
            ) : null}
            {detail?.report ? (
              <DownloadGradingReportButton
                label="Download PDF"
                result={detail}
                studentId={detail.student.id}
                studentName={detail.student.name}
                variant="outline"
              />
            ) : null}
            <button className="teacher-modal__close" onClick={onClose} type="button" aria-label="Close">
              ×
            </button>
          </div>
        </header>

        <div className="teacher-modal__body grading-hub__review-modal-body">
          {detailLoading ? (
            <div className="grading-hub__loading teacher-empty">Loading grading detail…</div>
          ) : null}

          {detail?.gradingStatus === 'FAILED' ? (
            <div className="grading-hub__alert grading-hub__alert--error">
              Grading failed{detail.gradingError ? `: ${detail.gradingError}` : '.'}
            </div>
          ) : null}

          {answerCopies.length ? (
            <section className="grading-hub__section">
              <div className="grading-hub__section-head">
                <h3>
                  <FileText size={15} />
                  Submitted work
                </h3>
              </div>
              <div className="grading-hub__attachments">
                {answerCopies.map((copy) => (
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

          {detail?.gradingSummary ? (
            <section className="grading-hub__section">
              <div className="grading-hub__section-head">
                <h3>Grading overview</h3>
                <p className="teacher-muted">Strengths, gaps, and where marks were lost.</p>
              </div>
              <TeacherGradingOverview summary={detail.gradingSummary as GradingSummary} />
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

          {detail?.report?.items?.length ? (
            <section className="grading-hub__section">
              <TeacherGradingQuestionCards items={detail.report.items} />
            </section>
          ) : null}

          {detail?.teacherNote ? (
            <section className="grading-hub__section">
              <div className="teacher-grading-overview__note">
                <strong>Teacher note</strong>
                <p>{detail.teacherNote}</p>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
