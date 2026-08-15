import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, FileText } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ClassLayout } from './ClassLayout';
import { fetchStudentLearningReflection } from '../../lib/queries';
import '../../styles/student-learning-reflection.css';

export function StudentLearningReflectionPage() {
  const navigate = useNavigate();
  const { classId = '', assignmentId = '' } = useParams();

  const reflection = useQuery({
    queryKey: ['student-learning-reflection', classId, assignmentId],
    queryFn: () => fetchStudentLearningReflection(classId, assignmentId),
    enabled: !!classId && !!assignmentId,
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => (query.state.status === 'error' ? 3000 : false),
  });

  const data = reflection.data;

  if (reflection.isLoading) {
    return (
      <ClassLayout>
        <div className="student-learning-reflection">Loading your learning reflection…</div>
      </ClassLayout>
    );
  }

  if (reflection.isError || !data) {
    return (
      <ClassLayout>
        <div className="student-learning-reflection">
          <p>Learning reflection is not available yet.</p>
          <p className="student-learning-reflection__snapshot-note">
            It appears after grading finishes and your teacher releases results. This page will refresh automatically.
          </p>
          <Button
            onClick={() => navigate(`/app/classes/${classId}/homework/${assignmentId}/attempt`)}
            type="button"
            variant="outline"
          >
            Back to homework
          </Button>
        </div>
      </ClassLayout>
    );
  }

  const gradedCopyHref =
    `/app/classes/${classId}/homework/${assignmentId}/attempt?graded=1#student-graded-report`;

  return (
    <ClassLayout>
      <div className="student-learning-reflection">
        <div className="student-learning-reflection__toolbar">
          <button
            className="student-inline-link student-learning-reflection__back"
            onClick={() => navigate(`/app/classes/${classId}/homework`)}
            type="button"
          >
            <ArrowLeft size={14} />
            Back to homework list
          </button>
        </div>

        <header className="student-learning-reflection__header">
          <p className="student-learning-reflection__eyebrow">Vedora</p>
          <h1 className="student-learning-reflection__title">Learning Reflection</h1>
          <p className="student-learning-reflection__submitted">
            <Check size={16} />
            Homework Submitted
          </p>
          <p className="student-learning-reflection__journey">Your learning journey for this assignment</p>
        </header>

        <section aria-label="View graded copy" className="student-learning-reflection__graded-cta">
          <div className="student-learning-reflection__graded-cta-copy">
            <span className="student-learning-reflection__graded-cta-icon" aria-hidden="true">
              <FileText size={22} strokeWidth={1.8} />
            </span>
            <div>
              <p className="student-learning-reflection__graded-cta-title">View graded copy</p>
              <p className="student-learning-reflection__graded-cta-subtitle">
                See your marks, feedback, and question-by-question breakdown
              </p>
            </div>
          </div>
          <Button fullWidth onClick={() => navigate(gradedCopyHref)} size="lg" type="button">
            Open graded copy
          </Button>
        </section>

        <section className="student-learning-reflection__section">
          <h2>Current Snapshot</h2>
          <div className="student-learning-reflection__snapshot-grid">
            <p className="student-learning-reflection__score">
              Homework Score{' '}
              <strong>
                {data.scoreEarned} / {data.scorePossible}
              </strong>
            </p>
            <p className="student-learning-reflection__topic">
              <strong>Topic:</strong> {data.topic}
            </p>
            <div className="student-learning-reflection__understanding">
              <span>
                <strong>Current Understanding</strong>
              </span>
              <span
                className={[
                  'student-learning-reflection__badge',
                  `student-learning-reflection__badge--${data.understandingLevel}`,
                ].join(' ')}
              >
                {data.understandingLabel}
              </span>
              <span>{data.understandingSubtext}</span>
            </div>
          </div>
          <p className="student-learning-reflection__snapshot-note">
            Understanding grows through practice. Every assignment helps your brain build stronger connections.
          </p>
        </section>
      </div>
    </ClassLayout>
  );
}

export default StudentLearningReflectionPage;
