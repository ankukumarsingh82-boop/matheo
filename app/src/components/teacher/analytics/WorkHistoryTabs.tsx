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

type Tab = 'assignments' | 'assessments' | 'practice';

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
  const [tab, setTab] = useState<Tab>('assignments');
  const [showAllPractice, setShowAllPractice] = useState(false);
  const [expandedSubmissionId, setExpandedSubmissionId] = useState<string | null>(null);

  const practiceRows = showAllPractice
    ? data.practiceAttempts
    : data.practiceAttempts.slice(0, 10);

  return (
    <div className="teacher-stack">
      <div className="teacher-filter-chips">
        {([
          ['assignments', `Assignments (${data.assignments.length})`],
          ['assessments', `Assessments (${data.assessments.length})`],
          ['practice', `Practice (${data.practiceAttempts.length})`],
        ] as const).map(([id, label]) => (
          <button
            className={`teacher-filter-chip${tab === id ? ' active' : ''}`}
            key={id}
            onClick={() => setTab(id)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'assignments' ? (
        data.assignments.length ? (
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
        ) : (
          <div className="teacher-empty">No assignments yet.</div>
        )
      ) : null}

      {tab === 'assessments' ? (
        data.assessments.length ? (
          <TeacherScrollFrame auto={data.assessments.length <= 6} tone="table">
            <table className="teacher-table">
              <thead>
                <tr>
                  <th>Assessment</th>
                  <th>Type</th>
                  <th>Score</th>
                  <th>Accuracy</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {data.assessments.map((assessment) => (
                  <tr key={assessment.sessionId}>
                    <td className="teacher-table__cell">
                      <div className="teacher-table__title teacher-truncate">{assessment.title}</div>
                    </td>
                    <td className="teacher-muted">{assessment.assessmentType}</td>
                    <td>{assessment.score} / {assessment.maxScore}</td>
                    <td>{Math.round(assessment.accuracyPct)}%</td>
                    <td className="teacher-muted">
                      {new Date(assessment.gradedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TeacherScrollFrame>
        ) : (
          <div className="teacher-empty">No assessments completed yet.</div>
        )
      ) : null}

      {tab === 'practice' ? (
        practiceRows.length ? (
          <div className="teacher-stack">
            <TeacherScrollFrame auto={practiceRows.length <= 6} tone="table">
              <table className="teacher-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Result</th>
                    <th>Duration</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {practiceRows.map((attempt) => (
                    <tr key={attempt.attemptId}>
                      <td className="teacher-table__cell">
                        <div className="teacher-table__title teacher-truncate">{attempt.source}</div>
                      </td>
                      <td>
                        <span className={`teacher-status-pill ${attempt.isCorrect ? 'success' : 'warning'}`}>
                          {attempt.isCorrect ? 'Correct' : 'Review'}
                        </span>
                      </td>
                      <td className="teacher-muted">{attempt.durationSec}s</td>
                      <td className="teacher-muted">
                        {new Date(attempt.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TeacherScrollFrame>
            {!showAllPractice && data.practiceAttempts.length > 10 ? (
              <button
                className="teacher-button ghost"
                onClick={() => setShowAllPractice(true)}
                type="button"
              >
                Show all ({data.practiceAttempts.length})
              </button>
            ) : null}
          </div>
        ) : (
          <div className="teacher-empty">No practice attempts in this class yet.</div>
        )
      ) : null}
    </div>
  );
}
