import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ClassLayout } from '../../components/student/ClassLayout';
import StudentAssignmentQuestions from '../../components/student/StudentAssignmentQuestions';
import { EmptyState } from '../../components/main/AppScaffold';
import MathText from '../../components/MathText';
import { fetchStudentClassPortal } from '../../lib/queries';
import { buildTeacherClassName } from '../../lib/teacherClassroom';
import { openFileUrl } from '../../lib/utils';

export default function ClassHomeworkPage() {
  const navigate = useNavigate();
  const { classId = '' } = useParams();
  const portal = useQuery({
    queryKey: ['student-class-portal', classId],
    queryFn: () => fetchStudentClassPortal(classId),
    enabled: !!classId,
  });

  const assignments = portal.data?.assignments ?? [];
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
          <div className="student-assignment-list">
            {assignments.map((assignment) => {
              const status = assignment.submission?.status ?? 'NOT_STARTED';
              const canAttempt = assignment.status === 'PUBLISHED'
                && status !== 'SUBMITTED'
                && status !== 'GRADED'
                && status !== 'RETURNED';
              const submitted = status === 'SUBMITTED' || status === 'GRADED' || status === 'RETURNED';
              const released = Boolean(assignment.submission?.releasedToStudentAt);
              const gradingInProgress = assignment.submission?.gradingStatus === 'QUEUED'
                || assignment.submission?.gradingStatus === 'PROCESSING';

              return (
                <article className="student-assignment-card" key={assignment.id}>
                  <div className="student-assignment-card__head">
                    <div className="student-assignment-card__copy">
                      <strong><MathText text={assignment.title} /></strong>
                      <div className="student-assignment-card__meta">
                        <span>{assignment.totalMarks ? `${assignment.totalMarks} marks` : 'Homework'}</span>
                        {assignment.dueAt ? (
                          <span>
                            {`Due ${new Date(assignment.dueAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <Badge variant={status === 'GRADED' ? 'success' : status === 'SUBMITTED' ? 'secondary' : 'outline'}>
                      {gradingInProgress ? 'GRADING' : status === 'NOT_STARTED' ? 'PUBLISHED' : status}
                    </Badge>
                  </div>

                  <div className="student-assignment-card__body">
                    <StudentAssignmentQuestions
                      instructions={assignment.instructions}
                      questions={assignment.questions}
                    />
                  </div>

                  <div className="student-assignment-card__actions">
                    {submitted ? (
                      <Button
                        onClick={() => navigate(`/app/classes/${classId}/homework/${assignment.id}/attempt`)}
                        type="button"
                        variant="outline"
                      >
                        View homework
                      </Button>
                    ) : null}
                    {assignment.fileUrl ? (
                      <button className="student-inline-link" type="button" onClick={() => openFileUrl(assignment.fileUrl)}>
                        Open PDF attachment
                      </button>
                    ) : null}
                    {assignment.submission?.marksScored != null ? (
                      <Badge variant="success">
                        {assignment.submission.marksScored} / {assignment.submission.maxMarks ?? assignment.totalMarks ?? '—'}
                      </Badge>
                    ) : null}
                    {released ? (
                      <Button
                        onClick={() => navigate(`/app/classes/${classId}/homework/${assignment.id}/attempt`)}
                        type="button"
                      >
                        View graded report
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
