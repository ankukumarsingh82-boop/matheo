import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { ClassLayout } from '../../components/student/ClassLayout';
import { AssignmentReportCard, ClassResultsEmpty } from '../../components/student/StudentGradingReportPanel';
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
          <p>Full graded reports appear here after your teacher releases them.</p>
        </section>

        <section className="student-results-reports">
          <div className="student-results-reports__head">
            <h3>Assignment reports</h3>
            <span>Newest first</span>
          </div>

          {!submissions.length ? (
            <ClassResultsEmpty />
          ) : (
            <div className="student-assignment-list">
              {submissions.map((assignment) => (
                <AssignmentReportCard
                  assignmentId={assignment.id}
                  classId={classId}
                  key={assignment.id}
                  released={Boolean(assignment.submission?.releasedToStudentAt)}
                  gradingStatus={assignment.submission?.gradingStatus}
                  status={assignment.submission?.status ?? 'SUBMITTED'}
                  submittedAt={assignment.submission?.submittedAt ?? null}
                  title={assignment.title}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </ClassLayout>
  );
}
