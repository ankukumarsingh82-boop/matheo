import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ClassLayout } from '../../components/student/ClassLayout';
import { DownloadGradingReportButton } from '../../components/grading/DownloadGradingReportButton';
import { AssignmentReportCard, ClassResultsEmpty } from '../../components/student/StudentGradingReportPanel';
import { fetchMe, fetchStudentClassPortal, fetchStudentGradingResult } from '../../lib/queries';
import { buildTeacherClassName, formatSubjectLabel } from '../../lib/teacherClassroom';
import { getFirstName } from '../../lib/user-name';

function ReleasedReportActions({
  classId,
  assignmentId,
  studentId,
  studentName,
  released,
}: {
  classId: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  released: boolean;
}) {
  const result = useQuery({
    queryKey: ['student-grading-result', classId, assignmentId, 'en'],
    queryFn: () => fetchStudentGradingResult(classId, assignmentId, 'en'),
    enabled: released,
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
  const navigate = useNavigate();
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
              ? `${buildTeacherClassName(classRoom)} · ${formatSubjectLabel(classRoom.subject)}`
              : 'Your class performance'}
          </p>
        </header>

        <section className="student-results-profile">
          <span className="student-class-hub__eyebrow">Student profile</span>
          <h2>{firstName}</h2>
          <p>Download graded PDFs after your teacher releases them. Learning reflections appear at the same time.</p>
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
              {submissions.map((assignment) => {
                const released = Boolean(assignment.submission?.releasedToStudentAt);
                return (
                <div className="student-results-report-card" key={assignment.id}>
                  <AssignmentReportCard
                    assignmentId={assignment.id}
                    classId={classId}
                    gradingError={assignment.submission?.gradingError}
                    gradingStatus={assignment.submission?.gradingStatus}
                    released={released}
                    status={assignment.submission?.status ?? 'SUBMITTED'}
                    submittedAt={assignment.submission?.submittedAt ?? null}
                    title={assignment.title}
                  />
                  {released ? (
                    <>
                      <ReleasedReportActions
                        assignmentId={assignment.id}
                        classId={classId}
                        released={released}
                        studentId={me.data?.id ?? 'student'}
                        studentName={me.data?.name ?? 'Student'}
                      />
                      <Button
                        onClick={() => navigate(`/app/classes/${classId}/homework/${assignment.id}/reflection`)}
                        type="button"
                        variant="outline"
                      >
                        View Learning Reflection
                      </Button>
                    </>
                  ) : null}
                </div>
              );
              })}
            </div>
          )}
        </section>
      </div>
    </ClassLayout>
  );
}
