import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import TeacherGradingOverview from '../../grading/TeacherGradingOverview';
import TeacherGradingQuestionCards from '../../grading/TeacherGradingQuestionCards';
import {
  fetchTeacherSubmissionGradingResult,
  type TeacherStudentAnalytics,
} from '../../../lib/queries';
import type { TeacherGradingReportItem } from '../../../types/grading';
import TeacherScrollFrame from '../TeacherScrollFrame';

function AssignmentPerQuestionBreakdown({
  classId,
  assignmentId,
  submissionId,
  open,
}: {
  classId: string;
  assignmentId: string;
  submissionId: string;
  open: boolean;
}) {
  const result = useQuery({
    queryKey: ['teacher-submission-grading-result', classId, assignmentId, submissionId],
    queryFn: () => fetchTeacherSubmissionGradingResult(classId, assignmentId, submissionId),
    enabled: open && !!classId && !!assignmentId && !!submissionId,
  });

  if (!open) return null;

  if (result.isLoading) {
    return <div className="teacher-empty">Loading per-question breakdown…</div>;
  }

  if (result.isError) {
    return <div className="teacher-empty">Could not load per-question breakdown. Try again.</div>;
  }

  const items = (result.data?.report?.items ?? []) as TeacherGradingReportItem[];
  if (!items.length) {
    return <div className="teacher-empty">No per-question breakdown available for this submission.</div>;
  }

  return <TeacherGradingQuestionCards items={items} />;
}

export default function WorkHistoryTabs({
  classId,
  data,
}: {
  classId: string;
  data: TeacherStudentAnalytics;
}) {
  const [expandedSubmissionId, setExpandedSubmissionId] = useState<string | null>(null);

  if (!data.assignments.length) {
    return <div className="teacher-empty">No assignments yet.</div>;
  }

  return (
    <TeacherScrollFrame auto={data.assignments.length <= 4} tone="list">
      <div className="teacher-analytics-list">
        {data.assignments.map((assignment) => {
          const expanded = expandedSubmissionId === assignment.submissionId;
          return (
            <article className="teacher-analytics-row" key={assignment.submissionId}>
              <div className="teacher-analytics-row__top">
                <div className="teacher-stack" style={{ gap: 4 }}>
                  <strong className="teacher-truncate">{assignment.title}</strong>
                  <div className="teacher-inline-summary">
                    <span className={`teacher-status-pill ${assignment.status === 'SUBMITTED' || assignment.status === 'GRADED' ? 'success' : 'muted'}`}>
                      {assignment.status}
                    </span>
                    {assignment.submittedAt ? (
                      <span className="teacher-muted">
                        {new Date(assignment.submittedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    ) : null}
                  </div>
                </div>
                <span className="teacher-status-pill muted">
                  {assignment.marksScored ?? '—'} / {assignment.maxMarks ?? '—'}
                </span>
              </div>
              {assignment.gradingSummary ? (
                <TeacherGradingOverview compact summary={assignment.gradingSummary} />
              ) : null}
              {classId && assignment.hasFullReport ? (
                <div className="teacher-stack" style={{ gap: 12 }}>
                  <div className="teacher-analytics-row__actions">
                    <button
                      className="teacher-button secondary"
                      onClick={() => {
                        setExpandedSubmissionId((current) =>
                          current === assignment.submissionId ? null : assignment.submissionId,
                        );
                      }}
                      type="button"
                    >
                      {expanded ? 'Hide Per-question Breakdown' : 'View Per-question Breakdown'}
                    </button>
                  </div>
                  <AssignmentPerQuestionBreakdown
                    assignmentId={assignment.assignmentId}
                    classId={classId}
                    open={expanded}
                    submissionId={assignment.submissionId}
                  />
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </TeacherScrollFrame>
  );
}
