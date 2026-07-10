import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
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
  gradingStatus,
}: {
  classId: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  gradingStatus?: string | null;
}) {
  const result = useQuery({
    queryKey: ['student-grading-result', classId, assignmentId],
    queryFn: () => fetchStudentGradingResult(classId, assignmentId),
    enabled: gradingStatus === 'COMPLETED',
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
      {!result.data.releasedAt ? (
        <span className="student-results-report-actions__hint">Full report pending teacher release</span>
      ) : null}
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
              ? `${buildTeacherClassName(classRoom)} · ${classRoom.subject}`
              : 'Your class performance'}
          </p>
        </header>

        <section className="student-results-profile">
          <span className="student-class-hub__eyebrow">Student profile</span>
          <h2>{firstName}</h2>
          <p>Download graded PDFs as soon as grading completes. Full reports appear after your teacher releases them.</p>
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
                  {assignment.submission?.gradingStatus === 'COMPLETED' ? (
                    <>
                      <ReleasedReportActions
                        assignmentId={assignment.id}
                        classId={classId}
                        gradingStatus={assignment.submission?.gradingStatus}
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
              ))}
            </div>
          )}
        </section>
      </div>
    </ClassLayout>
  );
}
