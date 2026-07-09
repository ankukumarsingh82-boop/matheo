import CorrectorMathText from '../CorrectorMathText';
import { formatGradingFlag, severityClass, type GradingSummary } from '../../types/grading';

export default function TeacherGradingOverview({
  summary,
  compact = false,
}: {
  summary: GradingSummary;
  compact?: boolean;
}) {
  const { attempt } = summary;

  return (
    <section className={`teacher-grading-overview${compact ? ' teacher-grading-overview--compact' : ''}`}>
      <header className="teacher-grading-overview__head">
        <div className="teacher-grading-overview__score">
          <span className="teacher-grading-overview__score-label">Score</span>
          <strong>
            {summary.scoreEarned}/{summary.scorePossible}
          </strong>
          <span className="teacher-grading-overview__band">
            {summary.scorePercent}% · Band {summary.letterBand}
          </span>
        </div>
        <p className="teacher-grading-overview__verdict">{summary.verdict}</p>
      </header>

      <div className="teacher-grading-overview__grid">
        <div className="teacher-grading-overview__card">
          <h3>Attempt</h3>
          <dl className="teacher-grading-overview__stats">
            <div>
              <dt>Answered</dt>
              <dd>
                {attempt.attempted}/{attempt.totalQuestions}
              </dd>
            </div>
            <div>
              <dt>Full marks</dt>
              <dd>{attempt.fullCount}</dd>
            </div>
            <div>
              <dt>Partial</dt>
              <dd>{attempt.partialCount}</dd>
            </div>
            <div>
              <dt>Zero</dt>
              <dd>{attempt.zeroCount}</dd>
            </div>
            <div>
              <dt>Blank</dt>
              <dd>{attempt.blankCount}</dd>
            </div>
          </dl>
        </div>

        <div className="teacher-grading-overview__card">
          <h3>Strength</h3>
          <p className="teacher-grading-overview__text">
            <CorrectorMathText mode="inline" text={summary.strength} />
          </p>
        </div>

        <div className="teacher-grading-overview__card teacher-grading-overview__card--gap">
          <h3>Priority gap</h3>
          <p className="teacher-grading-overview__text">
            <CorrectorMathText mode="inline" text={summary.priorityGap} />
          </p>
        </div>
      </div>

      {summary.weakConcepts.length ? (
        <div className="teacher-grading-overview__section">
          <h3>Weak areas</h3>
          <ul className="teacher-grading-overview__weak-list">
            {summary.weakConcepts.map((item) => (
              <li key={`${item.area}-${item.severity}`}>
                <strong>{item.area}</strong>
                <span className={`severity-badge ${severityClass(item.severity)}`}>{item.severity}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {summary.lostMarks.length ? (
        <div className="teacher-grading-overview__section">
          <h3>Lost marks</h3>
          <table className="teacher-table teacher-grading-overview__lost-table">
            <thead>
              <tr>
                <th>Q</th>
                <th>Marks</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {summary.lostMarks.map((item) => (
                <tr key={item.questionNumber}>
                  <td>Q{item.questionNumber}</td>
                  <td>
                    {item.awarded}/{item.max}
                  </td>
                  <td className="teacher-table__cell">
                    <CorrectorMathText mode="inline" text={item.reason} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {!compact ? (
        <p className="teacher-grading-overview__next">
          <strong>Class follow-up:</strong>{' '}
          <CorrectorMathText mode="inline" text={summary.nextStep} />
        </p>
      ) : null}

      {summary.flags.length ? (
        <div className="teacher-grading-overview__flags">
          {summary.flags.map((flag) => (
            <span className="teacher-status-pill warning" key={flag}>
              {formatGradingFlag(flag)}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}
