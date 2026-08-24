import { useEffect, useId, useState, type ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import AuthBlobImage from '../AuthBlobImage';
import CorrectorMathText from '../CorrectorMathText';
import { sortByQuestionNumber } from '../../lib/grading/compare-question-numbers';
import type { StudentGradingResult } from '../../lib/queries';

type Report = NonNullable<StudentGradingResult['report']>;
type ReportItem = Report['items'][number];

const SEVERITY_CLASS: Record<string, string> = {
  minor: 'severity-minor',
  moderate: 'severity-moderate',
  major: 'severity-major',
};

function isMcqReportItem(item: Pick<ReportItem, 'kind' | 'questionType'>) {
  return [item.kind, item.questionType].some(
    (value) => String(value ?? '').trim().toLowerCase() === 'mcq',
  );
}

function CollapsibleSection({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="report-collapse">
      <button
        aria-expanded={open}
        className="report-collapse__toggle"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <span>{title}</span>
        <ChevronDown
          aria-hidden="true"
          className={
            open
              ? 'report-collapse__chevron report-collapse__chevron--open'
              : 'report-collapse__chevron'
          }
          size={18}
        />
      </button>
      {open ? <div className="report-collapse__body">{children}</div> : null}
    </section>
  );
}

function modelSolutionBody(solution: NonNullable<ReportItem['modelSolution']>): string {
  const continuous = solution.solution?.trim();
  if (continuous) return continuous;
  return solution.steps
    .map((step) => step.text.trim())
    .filter(Boolean)
    .join('\n\n');
}

function ModelSolutionSection({ item }: { item: ReportItem }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const solution = item.modelSolution;

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const body = solution ? modelSolutionBody(solution) : '';
  if (!solution || !body) {
    return (
      <section className="model-solution">
        <p className="model-solution__unavailable" role="status">
          Solution unavailable for this question
        </p>
      </section>
    );
  }

  return (
    <section className="model-solution">
      <button className="model-solution__toggle" onClick={() => setOpen(true)} type="button">
        Solution
      </button>

      {open ? (
        <div
          aria-labelledby={titleId}
          aria-modal="true"
          className="model-solution-modal"
          onClick={() => setOpen(false)}
          role="dialog"
        >
          <div
            className="model-solution-modal__panel"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="model-solution-modal__header">
              <h3 id={titleId}>Solution — Question {item.questionNumber}</h3>
              <button
                aria-label="Close solution"
                className="model-solution-modal__close"
                onClick={() => setOpen(false)}
                type="button"
              >
                <X size={18} />
              </button>
            </div>

            <div className="model-solution-modal__body">
              <div className="model-solution__prose">
                <CorrectorMathText mode="block" text={body} />
              </div>

              {solution.finalAnswer ? (
                <p className="model-solution__final">
                  <strong>Final answer:</strong>{' '}
                  <CorrectorMathText mode="inline" text={solution.finalAnswer} />
                </p>
              ) : null}

              {solution.keyIdea ? (
                <p className="model-solution__final">
                  <strong>Key idea:</strong>{' '}
                  <CorrectorMathText mode="inline" text={solution.keyIdea} />
                </p>
              ) : null}
            </div>

            <div className="model-solution-modal__actions">
              <button
                className="model-solution__toggle"
                onClick={() => setOpen(false)}
                type="button"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function ResultCard({
  item,
  showStudentAnswer,
}: {
  item: ReportItem;
  showStudentAnswer: 'always' | 'mcq-only';
}) {
  const lowConfidence = item.confidence != null && item.confidence < 0.8;
  const studentWork = item.studentWork;
  const studentAnswer = item.extractedAnswer;
  const showAnswer =
    Boolean(studentAnswer) &&
    (showStudentAnswer === 'always' || isMcqReportItem(item));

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

      {item.prompt || item.diagramImageUrls?.length ? (
        <section>
          <h4>Problem</h4>
          {item.prompt ? <CorrectorMathText mode="block" text={item.prompt} /> : null}
          {item.diagramImageUrls?.length ? (
            <div className="ws-diagrams">
              {item.diagramImageUrls.map((src, index) => (
                <AuthBlobImage
                  key={`${src}-${index}`}
                  alt="Question diagram"
                  className="ws-diagram ws-diagram--image"
                  src={src}
                />
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {showAnswer ? (
        <section>
          <h4>Student answer</h4>
          <CorrectorMathText mode="inline" text={studentAnswer ?? ''} />
        </section>
      ) : null}

      {studentWork ? (
        <CollapsibleSection title="Student work">
          <CorrectorMathText mode="block" text={studentWork} />
        </CollapsibleSection>
      ) : null}

      {item.strengths?.length ? (
        <section>
          <h4>Strengths</h4>
          <ul className="strength-list">
            {item.strengths.map((strength) => (
              <li className="strength-item" key={strength}>
                <CorrectorMathText text={strength} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {item.markingRationale ? (
        <CollapsibleSection title="Marking rationale">
          <CorrectorMathText text={item.markingRationale} />
        </CollapsibleSection>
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
                <div>
                  <CorrectorMathText mode="auto" text={weakness.description} />
                </div>
                {weakness.evidence ? (
                  <div className="weakness-evidence">
                    <em>From your work:</em> <CorrectorMathText mode="auto" text={weakness.evidence} />
                  </div>
                ) : null}
                {weakness.remediation ? (
                  <div className="weakness-remediation">
                    <em>Try this:</em> <CorrectorMathText mode="auto" text={weakness.remediation} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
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
  showStudentAnswer = 'always',
}: {
  report: Report;
  teacherNote?: string | null;
  compact?: boolean;
  showStudentAnswer?: 'always' | 'mcq-only';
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
        {sortByQuestionNumber(report.items).map((item) => (
          <ResultCard item={item} key={item.questionNumber} showStudentAnswer={showStudentAnswer} />
        ))}
      </div>

      {teacherNote ? (
        <div className="student-note-banner">
          <CorrectorMathText text={teacherNote} />
        </div>
      ) : null}
    </div>
  );
}
