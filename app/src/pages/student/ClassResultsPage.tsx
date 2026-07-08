import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { ClassLayout } from '../../components/student/ClassLayout';
import { EmptyState } from '../../components/main/AppScaffold';
import MathText from '../../components/MathText';
import { fetchMe, fetchStudentClassPortal } from '../../lib/queries';
import { buildTeacherClassName } from '../../lib/teacherClassroom';
import { getFirstName } from '../../lib/user-name';

export default function ClassResultsPage() {
  const { classId = '' } = useParams();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const portal = useQuery({
    queryKey: ['student-class-portal', classId],
    queryFn: () => fetchStudentClassPortal(classId),
    enabled: !!classId,
  });

  const classRoom = portal.data?.classRoom;
  const submissions = (portal.data?.assignments ?? [])
    .filter((assignment) => assignment.submission && assignment.submission.status !== 'NOT_STARTED')
    .sort((a, b) => {
      const aTime = a.submission?.submittedAt ? Date.parse(a.submission.submittedAt) : 0;
      const bTime = b.submission?.submittedAt ? Date.parse(b.submission.submittedAt) : 0;
      return bTime - aTime;
    });

  const firstName = getFirstName(me.data?.name, 'Student');

  return (
    <ClassLayout>
      <div className="stitch-page student-class-page">
        <header className="stitch-page-header">
          <h1>Results</h1>
          <p>
            {classRoom
              ? `${buildTeacherClassName(classRoom)} · ${classRoom.subject}`
              : 'Your class performance'}
          </p>
        </header>

        <section className="student-results-profile">
          <span className="student-class-hub__eyebrow">Student profile</span>
          <h2>{firstName}</h2>
          <p>
            A richer learning profile for this class will appear here. Assignment-wise AI reports will
            be added after automated grading ships.
          </p>
        </section>

        <section className="student-results-reports">
          <div className="student-results-reports__head">
            <h3>Assignment reports</h3>
            <span>Newest first</span>
          </div>

          {!submissions.length ? (
            <EmptyState
              description="Submit homework to see assignment reports here."
              title="No reports yet"
            />
          ) : (
            <div className="student-assignment-list">
              {submissions.map((assignment) => (
                <article className="student-assignment-card" key={assignment.id}>
                  <div className="student-assignment-card__head">
                    <div className="student-assignment-card__copy">
                      <strong><MathText text={assignment.title} /></strong>
                      <div className="student-assignment-card__meta">
                        {assignment.submission?.submittedAt ? (
                          <span>
                            {`Submitted ${new Date(assignment.submission.submittedAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}`}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <Badge variant={assignment.submission?.status === 'GRADED' ? 'success' : 'secondary'}>
                      {assignment.submission?.status}
                    </Badge>
                  </div>

                  {assignment.submission?.marksScored != null ? (
                    <div className="student-results-report-score">
                      Score: {assignment.submission.marksScored} / {assignment.submission.maxMarks ?? assignment.totalMarks ?? '—'}
                    </div>
                  ) : (
                    <div className="student-results-report-score student-results-report-score--pending">
                      Detailed AI report coming soon
                    </div>
                  )}

                  {assignment.submission?.teacherNote ? (
                    <div className="student-note-banner"><MathText text={assignment.submission.teacherNote} /></div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </ClassLayout>
  );
}
