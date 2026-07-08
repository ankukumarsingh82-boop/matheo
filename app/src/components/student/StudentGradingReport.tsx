import MathText from '../MathText';
import type { StudentGradingResult } from '../../lib/queries';

type Report = NonNullable<StudentGradingResult['report']>;

const SEVERITY_CLASS: Record<string, string> = {
  minor: 'student-grade-severity--minor',
  moderate: 'student-grade-severity--moderate',
  major: 'student-grade-severity--major',
};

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
    <div className={`student-grading-report${compact ? ' student-grading-report--compact' : ''}`}>
      <div className="student-grading-report__summary">
        <div className="student-grading-report__score">
          {report.scoreEarned} / {report.scorePossible}
          <span className="student-grading-report__band">{report.letterBand}</span>
        </div>
        <p className="student-grading-report__verdict">{report.verdict}</p>
      </div>

      <div className="student-grading-report__items">
        {report.items.map((item) => {
          const lowConfidence = item.confidence != null && item.confidence < 0.8;
          return (
            <article className="student-grading-report__item" key={item.questionNumber}>
              <header className="student-grading-report__item-head">
                <strong>Question {item.questionNumber}</strong>
                <span>{item.awardedMarks ?? 0}/{item.maxMarks} marks</span>
              </header>

              {lowConfidence ? (
                <p className="student-grading-report__warning">
                  Low extraction confidence ({Math.round((item.confidence ?? 0) * 100)}%). Ask your teacher if something looks wrong.
                </p>
              ) : null}

              {item.feedback ? (
                <p className="student-grading-report__feedback">
                  <MathText text={item.feedback} />
                </p>
              ) : null}

              {item.prompt ? (
                <section className="student-grading-report__section">
                  <h4>Problem</h4>
                  <MathText text={item.prompt} />
                </section>
              ) : null}

              {item.extractedAnswer ? (
                <section className="student-grading-report__section">
                  <h4>Your answer</h4>
                  <MathText text={item.extractedAnswer} />
                </section>
              ) : null}

              {item.studentWork ? (
                <section className="student-grading-report__section">
                  <h4>Your work</h4>
                  <MathText text={item.studentWork} />
                </section>
              ) : null}

              {item.markingRationale ? (
                <section className="student-grading-report__section">
                  <h4>Marking rationale</h4>
                  <MathText text={item.markingRationale} />
                </section>
              ) : null}

              {item.strengths?.length ? (
                <section className="student-grading-report__section">
                  <h4>Strengths</h4>
                  <ul>
                    {item.strengths.map((strength) => (
                      <li key={strength}><MathText text={strength} /></li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {item.conceptualWeaknesses?.length ? (
                <section className="student-grading-report__section">
                  <h4>Areas to improve</h4>
                  <ul className="student-grading-report__weaknesses">
                    {item.conceptualWeaknesses.map((weakness, index) => (
                      <li key={`${weakness.area}-${index}`}>
                        <div className="student-grading-report__weakness-head">
                          <strong>{weakness.area}</strong>
                          <span className={`student-grade-severity ${SEVERITY_CLASS[weakness.severity] ?? ''}`}>
                            {weakness.severity}
                          </span>
                        </div>
                        <MathText text={weakness.description} />
                        {weakness.remediation ? (
                          <p className="student-grading-report__remediation">
                            <MathText text={weakness.remediation} />
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </article>
          );
        })}
      </div>

      {report.improvementFocus ? (
        <p className="student-grading-report__focus">
          <strong>Next step:</strong> <MathText text={report.improvementFocus} />
        </p>
      ) : null}

      {teacherNote ? (
        <div className="student-note-banner">
          <MathText text={teacherNote} />
        </div>
      ) : null}
    </div>
  );
}
