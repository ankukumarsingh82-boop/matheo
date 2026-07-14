import { useState } from 'react';
import CorrectorMathText from '../CorrectorMathText';
import type { StudentGradingResult } from '../../lib/queries';

type Report = NonNullable<StudentGradingResult['report']>;
type ReportItem = Report['items'][number];

const SEVERITY_CLASS: Record<string, string> = {
  minor: 'severity-minor',
  moderate: 'severity-moderate',
  major: 'severity-major',
};

function ModelSolutionSection({ item }: { item: ReportItem }) {
  const [open, setOpen] = useState(false);
  const solution = item.modelSolution;
  if (!solution?.steps?.length) return null;

  const focusIds = new Set(item.solutionFocus?.stepIds ?? []);
  const focusNote = item.solutionFocus?.note?.trim() || null;

  return (
    <section className="model-solution">
      <button
        aria-expanded={open}
        className="model-solution__toggle"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        {open ? 'Hide correct answer' : 'See correct answer'}
      </button>

      {open ? (
        <div className="model-solution__body">
          {focusNote ? (
            <p className="model-solution__focus-note">
              <CorrectorMathText mode="inline" text={focusNote} />
            </p>
          ) : null}

          <ol className="model-solution__steps">
            {solution.steps.map((step) => {
              const highlighted = focusIds.has(step.id);
              return (
                <li
                  className={highlighted ? 'model-solution__step model-solution__step--focus' : 'model-solution__step'}
                  key={step.id}
                >
                  {highlighted ? (
                    <span className="model-solution__focus-label">Read carefully</span>
                  ) : null}
                  <CorrectorMathText mode="block" text={step.text} />
                </li>
              );
            })}
          </ol>

          {solution.finalAnswer ? (
            <p className="model-solution__final">
              <strong>Final answer:</strong>{' '}
              <CorrectorMathText mode="inline" text={solution.finalAnswer} />
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ResultCard({ item }: { item: ReportItem }) {
  const lowConfidence = item.confidence != null && item.confidence < 0.8;
  const studentWork = item.studentWork;
  const studentAnswer = item.extractedAnswer;

  return (
    <article className="result-card">
      <header>
        <h3>Question {item.questionNumber}</h3>
        <span className="marks">
          {item.awardedMarks ?? 0}/{item.maxMarks} marks
        </span>
      </header>

      {lowConfidence ? (
        <p className="warning-banner">
          Low extraction confidence ({Math.round((item.confidence ?? 0) * 100)}%).
          Review the extracted answer before trusting marks.
        </p>
      ) : null}

      {item.feedback ? (
        <p className="banner">
          <CorrectorMathText mode="inline" text={item.feedback} />
        </p>
      ) : null}

      {item.prompt ? (
        <section>
          <h4>Problem</h4>
          <CorrectorMathText mode="block" text={item.prompt} />
        </section>
      ) : null}

      {studentAnswer ? (
        <section>
          <h4>Student answer</h4>
          <CorrectorMathText mode="inline" text={studentAnswer} />
        </section>
      ) : null}

      {studentWork ? (
        <section>
          <h4>Student work</h4>
          <CorrectorMathText mode="block" text={studentWork} />
        </section>
      ) : null}

      {item.markingRationale ? (
        <section>
          <h4>Marking rationale</h4>
          <CorrectorMathText text={item.markingRationale} />
        </section>
      ) : null}

      {item.strengths?.length ? (
        <section>
          <h4>Strengths</h4>
          <ul>
            {item.strengths.map((strength) => (
              <li key={strength}>
                <CorrectorMathText text={strength} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {item.conceptualWeaknesses?.length ? (
        <section>
          <h4>What to improve</h4>
          <ul className="weakness-list">
            {item.conceptualWeaknesses.map((weakness, index) => (
              <li className="weakness-item" key={`${weakness.area}-${index}`}>
                <div className="weakness-header">
                  <strong>{weakness.area}</strong>
                  <span className={`severity-badge ${SEVERITY_CLASS[weakness.severity.toLowerCase()] ?? ''}`}>
                    {weakness.severity}
                  </span>
                </div>
                <p>
                  <CorrectorMathText mode="inline" text={weakness.description} />
                </p>
                {weakness.evidence ? (
                  <p className="weakness-evidence">
                    <em>From your work:</em> <CorrectorMathText mode="inline" text={weakness.evidence} />
                  </p>
                ) : null}
                {weakness.remediation ? (
                  <p className="weakness-remediation">
                    <em>Try this:</em> <CorrectorMathText mode="inline" text={weakness.remediation} />
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {item.improvementFocus ? (
        <section>
          <h4>Improvement focus</h4>
          <CorrectorMathText text={item.improvementFocus} />
        </section>
      ) : null}

      <ModelSolutionSection item={item} />
    </article>
  );
}

export default function StudentGradingReport({
  report,
  teacherNote,
  compact = false,
}: {
  report: Report;
  teacherNote?: string | null;
  compact?: boolean;
}) {
  return (
    <div className={`student-grading-report corrector-report${compact ? ' student-grading-report--compact' : ''}`}>
      <div className="candidate-result-header">
        <div className="student-grading-report__summary">
          <div className="candidate-score">
            <span className="candidate-name">Your score</span>
            <span className="marks">{report.scoreEarned} / {report.scorePossible} marks</span>
          </div>
          <p className="student-grading-report__verdict">{report.verdict}</p>
        </div>
      </div>

      <div className="candidate-items">
        {report.items.map((item) => (
          <ResultCard item={item} key={item.questionNumber} />
        ))}
      </div>

      {report.improvementFocus ? (
        <p className="student-grading-report__focus">
          <strong>Next step:</strong> <CorrectorMathText mode="inline" text={report.improvementFocus} />
        </p>
      ) : null}

      {teacherNote ? (
        <div className="student-note-banner">
          <CorrectorMathText text={teacherNote} />
        </div>
      ) : null}
    </div>
  );
}
