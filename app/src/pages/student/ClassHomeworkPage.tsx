import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ClassLayout } from '../../components/student/ClassLayout';
import { EmptyState } from '../../components/main/AppScaffold';
import MathText from '../../components/MathText';
import { fetchStudentClassPortal } from '../../lib/queries';
import { buildTeacherClassName } from '../../lib/teacherClassroom';
import { openFileUrl } from '../../lib/utils';

function assignmentSortScore(assignment: {
  dueAt: string | null;
  submission?: { status?: string; gradingStatus?: string } | null;
}) {
  const status = assignment.submission?.status ?? 'NOT_STARTED';
  const gradingStatus = assignment.submission?.gradingStatus;
  const pending = status === 'NOT_STARTED';
  const grading = gradingStatus === 'QUEUED' || gradingStatus === 'PROCESSING';
  const dueMs = assignment.dueAt ? new Date(assignment.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
  const priority = pending ? 0 : grading ? 1 : 2;
  return [priority, dueMs] as const;
}

function resolveHomeworkBadge(assignment: {
  submission?: { status?: string; gradingStatus?: string; releasedToStudentAt?: string | null } | null;
}) {
  const status = assignment.submission?.status ?? 'NOT_STARTED';
  const gradingStatus = assignment.submission?.gradingStatus;
  if (gradingStatus === 'FAILED') return { label: 'FAILED', variant: 'destructive' as const };
  if (gradingStatus === 'QUEUED' || gradingStatus === 'PROCESSING') {
    return { label: 'GRADING', variant: 'secondary' as const };
  }
  if (assignment.submission?.releasedToStudentAt) return { label: 'GRADED', variant: 'success' as const };
  if (status === 'SUBMITTED') return { label: 'SUBMITTED', variant: 'secondary' as const };
  if (status === 'GRADED' || status === 'RETURNED') return { label: 'GRADED', variant: 'success' as const };
  return { label: 'PUBLISHED', variant: 'outline' as const };
}

export default function ClassHomeworkPage() {
  const navigate = useNavigate();
  const { classId = '' } = useParams();
  const portal = useQuery({
    queryKey: ['student-class-portal', classId],
    queryFn: () => fetchStudentClassPortal(classId),
    enabled: !!classId,
    refetchInterval: (query) => {
      const items = query.state.data?.assignments ?? [];
      const needsPoll = items.some((assignment) => {
        const gradingStatus = assignment.submission?.gradingStatus;
        return gradingStatus === 'QUEUED' || gradingStatus === 'PROCESSING';
      });
      return needsPoll ? 5000 : false;
    },
  });

  const assignments = useMemo(
    () => [...(portal.data?.assignments ?? [])].sort((left, right) => {
      const [leftPriority, leftDue] = assignmentSortScore(left);
      const [rightPriority, rightDue] = assignmentSortScore(right);
      if (leftPriority !== rightPriority) return leftPriority - rightPriority;
      return leftDue - rightDue;
    }),
    [portal.data?.assignments],
  );
  const classRoom = portal.data?.classRoom;

  return (
    <ClassLayout>
      <div className="stitch-page student-class-page">
        <header className="stitch-page-header">
          <h1>Homework</h1>
          <p>
            {classRoom
              ? `${buildTeacherClassName(classRoom)} · ${classRoom.subject}`
              : 'Assignments from your teacher'}
          </p>
        </header>

        {!assignments.length ? (
          <EmptyState description="Check back later for new assignments." title="Wohoo! No work right now" />
        ) : (
          <div className="student-assignment-list student-assignment-list--compact">
            {assignments.map((assignment) => {
              const status = assignment.submission?.status ?? 'NOT_STARTED';
              const canAttempt = assignment.status === 'PUBLISHED'
                && status !== 'SUBMITTED'
                && status !== 'GRADED'
                && status !== 'RETURNED';
              const submitted = status === 'SUBMITTED' || status === 'GRADED' || status === 'RETURNED';
              const released = Boolean(assignment.submission?.releasedToStudentAt);
              const gradingComplete = assignment.submission?.gradingStatus === 'COMPLETED';
              const gradingFailed = assignment.submission?.gradingStatus === 'FAILED';
              const badge = resolveHomeworkBadge(assignment);
              const overdue = assignment.dueAt ? new Date(assignment.dueAt).getTime() < Date.now() && canAttempt : false;
              const topic = assignment.topic ?? assignment.chapterLabel ?? assignment.exerciseLabel;

              return (
                <article className="student-assignment-card student-assignment-card--compact" key={assignment.id}>
                  <div className="student-assignment-card__head">
                    <div className="student-assignment-card__copy">
                      <strong><MathText text={assignment.title} /></strong>
                      {topic ? (
                        <p className="student-assignment-card__topic">{topic}</p>
                      ) : null}
                      <div className="student-assignment-card__meta">
                        <span>{assignment.totalMarks ? `${assignment.totalMarks} marks` : 'Homework'}</span>
                        {assignment.dueAt ? (
                          <span className={overdue ? 'student-assignment-card__due--overdue' : undefined}>
                            {overdue ? 'Overdue · ' : 'Due '}
                            {new Date(assignment.dueAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                  </div>

                  <div className="student-assignment-card__actions">
                    {assignment.fileUrl ? (
                      <button
                        className="student-inline-link"
                        type="button"
                        onClick={() => void openFileUrl(assignment.fileUrl, {
                          filename: assignment.fileName ?? 'homework.pdf',
                        })}
                      >
                        Open PDF attachment
                      </button>
                    ) : null}
                    {released && assignment.submission?.marksScored != null ? (
                      <Badge variant="success">
                        {assignment.submission.marksScored} / {assignment.submission.maxMarks ?? assignment.totalMarks ?? '—'}
                      </Badge>
                    ) : null}
                    {gradingFailed ? (
                      <Button
                        onClick={() => navigate(`/app/classes/${classId}/homework/${assignment.id}/attempt`)}
                        type="button"
                        variant="outline"
                      >
                        View submission
                      </Button>
                    ) : null}
                    {gradingComplete ? (
                      <Button
                        onClick={() => navigate(`/app/classes/${classId}/homework/${assignment.id}/reflection`)}
                        type="button"
                      >
                        View graded report
                      </Button>
                    ) : submitted ? (
                      <Button
                        onClick={() => navigate(`/app/classes/${classId}/homework/${assignment.id}/attempt`)}
                        type="button"
                        variant="outline"
                      >
                        View homework
                      </Button>
                    ) : null}
                    {canAttempt ? (
                      <Button
                        onClick={() => navigate(`/app/classes/${classId}/homework/${assignment.id}/attempt`)}
                        type="button"
                      >
                        Attempt now
                        <ArrowRight size={14} />
                      </Button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </ClassLayout>
  );
}
