import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, FileText } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import CorrectorMathText from '../CorrectorMathText';
import { ClassLayout } from './ClassLayout';
import { fetchStudentLearningReflection } from '../../lib/queries';
import '../../styles/student-learning-reflection.css';

const NEXT_OPPORTUNITY_HABIT_LINE =
  'Improving this one habit will make the biggest difference next time.';

function growthTrendIcon(kind: string) {
  if (kind === 'improving') return '📈';
  if (kind === 'declining') return '📉';
  if (kind === 'first') return '🌱';
  return '➡️';
}

export function StudentLearningReflectionPage() {
  const navigate = useNavigate();
  const { classId = '', assignmentId = '' } = useParams();

  const reflection = useQuery({
    queryKey: ['student-learning-reflection', classId, assignmentId],
    queryFn: () => fetchStudentLearningReflection(classId, assignmentId),
    enabled: !!classId && !!assignmentId,
    retry: false,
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

        <section className="student-learning-reflection__section">
          <h2>Your Growth</h2>
          {data.growth.kind === 'first' ? (
            <p className="student-learning-reflection__growth-message">{data.growth.message}</p>
          ) : (
            <>
              <table className="student-learning-reflection__growth-table">
                <thead>
                  <tr>
                    <th>Last Time</th>
                    <th>Today</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      {data.growth.previousScore != null && data.growth.previousMaxMarks != null
                        ? `${data.growth.previousScore}/${data.growth.previousMaxMarks}`
                        : '—'}
                    </td>
                    <td>
                      {data.scoreEarned}/{data.scorePossible}
                    </td>
                  </tr>
                </tbody>
              </table>
              <p
                className={[
                  'student-learning-reflection__growth-message',
                  data.growth.kind === 'improving'
                    ? 'student-learning-reflection__growth-message--improving'
                    : data.growth.kind === 'declining'
                      ? 'student-learning-reflection__growth-message--declining'
                      : '',
                ].filter(Boolean).join(' ')}
              >
                {growthTrendIcon(data.growth.kind)} {data.growth.message}
              </p>
            </>
          )}
        </section>

        <section className="student-learning-reflection__section">
          <h2>What You Did Well</h2>
          <blockquote className="student-learning-reflection__quote">
            <CorrectorMathText text={data.strength} />
          </blockquote>
        </section>

        <section className="student-learning-reflection__section">
          <h2>Your Next Opportunity</h2>
          <p>Focus on:</p>
          <p className="student-learning-reflection__next-focus">
            <CorrectorMathText mode="inline" text={data.nextOpportunity} />
          </p>
          <p className="student-learning-reflection__next-habit">{NEXT_OPPORTUNITY_HABIT_LINE}</p>
        </section>

        <section className="student-learning-reflection__section student-learning-reflection__remember">
          <h2>Remember</h2>
          <blockquote className="student-learning-reflection__quote">{data.rememberQuote}</blockquote>
        </section>

        <footer className="student-learning-reflection__footer">{data.footerQuote}</footer>
      </div>
    </ClassLayout>
  );
}

export default StudentLearningReflectionPage;
