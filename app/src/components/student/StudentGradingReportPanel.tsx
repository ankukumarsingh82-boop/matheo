import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { EmptyState } from '../../components/main/AppScaffold';
import MathText from '../../components/MathText';
import StudentGradingReport from '../../components/student/StudentGradingReport';
import { readFeedbackStyle, writeFeedbackStyle, type FeedbackStyle } from '../../lib/feedback-style';
import { fetchStudentGradingResult } from '../../lib/queries';

export function StudentGradingReportPanel({
  classId,
  assignmentId,
  released,
  gradingStatus,
  gradingError,
  compact = false,
  onReopenGradingProgress,
}: {
  classId: string;
  assignmentId: string;
  released: boolean;
  gradingStatus?: string | null;
  gradingError?: string | null;
  compact?: boolean;
  onReopenGradingProgress?: () => void;
}) {
  const canLoadResult = released;
  const [style, setStyle] = useState<FeedbackStyle>(readFeedbackStyle);

  const result = useQuery({
    queryKey: ['student-grading-result', classId, assignmentId, style],
    queryFn: () => fetchStudentGradingResult(classId, assignmentId, style),
    enabled: canLoadResult,
    retry: false,
    placeholderData: keepPreviousData,
  });

  const onSelectStyle = (next: FeedbackStyle) => {
    writeFeedbackStyle(next);
    setStyle(next);
  };

  if (gradingStatus === 'FAILED') {
    return (
      <div className="student-grading-status student-grading-status--failed">
        <p>Grading failed. Your submission was saved — please contact your teacher or try submitting again.</p>
        {gradingError ? (
          <p className="student-grading-status__hint">{gradingError}</p>
        ) : null}
      </div>
    );
  }

  if (gradingStatus === 'QUEUED' || gradingStatus === 'PROCESSING') {
    return (
      <div className="student-grading-status student-grading-status--inline">
        <p>AI is grading your work. This usually takes about a minute.</p>
        {onReopenGradingProgress ? (
          <button className="student-grading-status__reopen" onClick={onReopenGradingProgress} type="button">
            View live grading progress
          </button>
        ) : null}
      </div>
    );
  }

  if (!canLoadResult) {
    return (
      <div className="student-results-report-score student-results-report-score--pending">
        {gradingStatus === 'COMPLETED'
          ? 'Your graded copy and learning reflection will appear here after your teacher approves them.'
          : 'Results will appear here after grading completes and your teacher releases them.'}
      </div>
    );
  }

  if (result.isLoading && !result.data) {
    return (
      <div className="student-results-report-score student-results-report-score--pending">
        Loading graded report…
      </div>
    );
  }

  if (result.isError && !result.data) {
    return (
      <div className="student-results-report-score student-results-report-score--pending">
        Could not load your graded report. Try again in a moment.
      </div>
    );
  }

  if (result.data?.report) {
    const hinglishAvailable = result.data.hinglishAvailable === true;
    const warning =
      !result.isFetching && !result.isPlaceholderData
        ? result.data.feedbackStyleWarning
        : null;
    const switching =
      hinglishAvailable
      && result.isFetching
      && style === 'hinglish'
      && result.data.feedbackStyle !== 'hinglish';

    return (
      <div className="student-grading-report-panel">
        {hinglishAvailable ? (
          <div className="feedback-style-bar">
            <div className="feedback-style-toggle" role="group" aria-label="Feedback language">
              <button
                className={style === 'en' ? 'is-active' : undefined}
                onClick={() => onSelectStyle('en')}
                type="button"
              >
                English
              </button>
              <button
                className={style === 'hinglish' ? 'is-active' : undefined}
                onClick={() => onSelectStyle('hinglish')}
                type="button"
              >
                Hinglish
              </button>
            </div>
            <p className="feedback-style-bar__hint">Hinglish is WhatsApp-style Hindi</p>
          </div>
        ) : null}
        {warning ? (
          <p className="feedback-style-bar__warning" role="status">
            {warning}
          </p>
        ) : null}
        {switching ? (
          <p className="feedback-style-bar__status" role="status">
            Rewriting feedback in Hinglish…
          </p>
        ) : null}
        <StudentGradingReport
          compact={compact}
          report={result.data.report}
          showStudentAnswer="mcq-only"
          teacherNote={result.data.teacherNote}
        />
      </div>
    );
  }

  return (
    <div className="student-results-report-score">
      Score: {result.data?.marksScored ?? '—'} / {result.data?.maxMarks ?? '—'}
    </div>
  );
}

export function AssignmentReportCard({
  classId,
  assignmentId,
  title,
  submittedAt,
  status,
  released,
  gradingStatus,
  gradingError,
}: {
  classId: string;
  assignmentId: string;
  title: string;
  submittedAt: string | null;
  status: string;
  released: boolean;
  gradingStatus?: string | null;
  gradingError?: string | null;
}) {
  return (
    <article className="student-assignment-card">
      <div className="student-assignment-card__head">
        <div className="student-assignment-card__copy">
          <strong><MathText text={title} /></strong>
          <div className="student-assignment-card__meta">
            {submittedAt ? (
              <span>
                {`Submitted ${new Date(submittedAt).toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}`}
              </span>
            ) : null}
          </div>
        </div>
        <span className={`student-assignment-card__status student-assignment-card__status--${released ? 'released' : 'pending'}`}>
          {released ? 'Released' : status}
        </span>
      </div>

      <StudentGradingReportPanel
        assignmentId={assignmentId}
        classId={classId}
        gradingError={gradingError}
        gradingStatus={gradingStatus}
        released={released}
      />
    </article>
  );
}

export function ClassResultsEmpty() {
  return (
    <EmptyState
      description="Submit homework to see assignment reports here."
      title="No reports yet"
    />
  );
}
