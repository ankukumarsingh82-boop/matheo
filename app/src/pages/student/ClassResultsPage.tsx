import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { ClassLayout } from '../../components/student/ClassLayout';
import { DownloadGradingReportButton } from '../../components/grading/DownloadGradingReportButton';
import { AssignmentReportCard, ClassResultsEmpty } from '../../components/student/StudentGradingReportPanel';
import { fetchMe, fetchStudentClassPortal, fetchStudentGradingResult } from '../../lib/queries';
import { buildTeacherClassName } from '../../lib/teacherClassroom';
import { getFirstName } from '../../lib/user-name';

function ReleasedReportActions({
  classId,
  assignmentId,
  studentId,
  studentName,
}: {
  classId: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
}) {
  const result = useQuery({
    queryKey: ['student-grading-result', classId, assignmentId],
    queryFn: () => fetchStudentGradingResult(classId, assignmentId),
    retry: false,
  });

  if (!result.data?.report) return null;

  return (
    <div className="student-results-report-actions">
      <DownloadGradingReportButton
        label="Download PDF"
        result={result.data}
        studentId={studentId}
        studentName={studentName}
      />
    </div>
  );
}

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
                <div className="student-results-report-card" key={assignment.id}>
                  <AssignmentReportCard
                    assignmentId={assignment.id}
                    classId={classId}
                    gradingError={assignment.submission?.gradingError}
                    gradingStatus={assignment.submission?.gradingStatus}
                    released={Boolean(assignment.submission?.releasedToStudentAt)}
                    status={assignment.submission?.status ?? 'SUBMITTED'}
                    submittedAt={assignment.submission?.submittedAt ?? null}
                    title={assignment.title}
                  />
                  {assignment.submission?.releasedToStudentAt ? (
                    <ReleasedReportActions
                      assignmentId={assignment.id}
                      classId={classId}
                      studentId={me.data?.id ?? 'student'}
                      studentName={me.data?.name ?? 'Student'}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </ClassLayout>
  );
}
