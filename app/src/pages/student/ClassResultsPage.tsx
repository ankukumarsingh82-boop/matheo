import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { ClassLayout } from '../../components/student/ClassLayout';
import { EmptyState } from '../../components/main/AppScaffold';
import MathText from '../../components/MathText';
import { fetchMe, fetchStudentClassPortal, fetchStudentGradingResult } from '../../lib/queries';
import { buildTeacherClassName } from '../../lib/teacherClassroom';
import { getFirstName } from '../../lib/user-name';

function AssignmentReportCard({
  classId,
  assignmentId,
  title,
  submittedAt,
  status,
  released,
}: {
  classId: string;
  assignmentId: string;
  title: string;
  submittedAt: string | null;
  status: string;
  released: boolean;
}) {
  const result = useQuery({
    queryKey: ['student-grading-result', classId, assignmentId],
    queryFn: () => fetchStudentGradingResult(classId, assignmentId),
    enabled: released,
    retry: false,
  });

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
        <Badge variant={released ? 'success' : 'secondary'}>
          {released ? 'Released' : status}
        </Badge>
      </div>

      {!released ? (
        <div className="student-results-report-score student-results-report-score--pending">
          Results will appear here after your teacher releases them.
        </div>
      ) : result.isLoading ? (
        <div className="student-results-report-score student-results-report-score--pending">
          Loading report…
        </div>
      ) : result.data?.report ? (
        <>
          <div className="student-results-report-score">
            Score: {result.data.report.scoreEarned} / {result.data.report.scorePossible} ({result.data.report.letterBand})
          </div>
          <p className="student-results-report-verdict">{result.data.report.verdict}</p>
          <div className="student-results-report-items">
            {result.data.report.items.map((item) => (
              <div className="student-results-report-item" key={item.questionNumber}>
                <strong>Q{item.questionNumber}</strong>
                <span>{item.awardedMarks ?? 0}/{item.maxMarks}</span>
                {item.feedback ? <p>{item.feedback}</p> : null}
              </div>
            ))}
          </div>
          <p className="student-results-report-focus">{result.data.report.improvementFocus}</p>
        </>
      ) : (
        <div className="student-results-report-score">
          Score: {result.data?.marksScored ?? '—'} / {result.data?.maxMarks ?? '—'}
        </div>
      )}

      {result.data?.teacherNote ? (
        <div className="student-note-banner"><MathText text={result.data.teacherNote} /></div>
      ) : null}
    </article>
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
          <p>Assignment reports appear here after your teacher releases grades.</p>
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
                <AssignmentReportCard
                  assignmentId={assignment.id}
                  classId={classId}
                  key={assignment.id}
                  released={Boolean(assignment.submission?.releasedToStudentAt)}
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
