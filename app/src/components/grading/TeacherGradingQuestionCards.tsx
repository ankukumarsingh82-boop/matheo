import { useState } from 'react';
import CorrectorMathText from '../CorrectorMathText';
import StepwiseMarkingPanel from './StepwiseMarkingPanel';
import { sortByQuestionNumber } from '../../lib/grading/compare-question-numbers';
import { severityClass, type TeacherGradingReportItem } from '../../types/grading';

function TeacherQuestionCard({ item }: { item: TeacherGradingReportItem }) {
  const [expanded, setExpanded] = useState(false);
  const gapAreas = item.conceptualWeaknesses?.map((weakness) => weakness.area) ?? [];
  const lowConfidence = item.confidence != null && item.confidence < 0.8;
  const hasStepResults = Boolean(item.stepResults?.length);

  return (
    <article className="teacher-question-card">
      <header className="teacher-question-card__head">
        <div>
          <h4>Question {item.questionNumber}</h4>
          {item.feedback ? (
            <p className="teacher-question-card__feedback">
              <CorrectorMathText mode="inline" text={item.feedback} />
            </p>
          ) : null}
        </div>
        <span className="teacher-question-card__marks">
          {item.awardedMarks ?? 0}/{item.maxMarks}
        </span>
      </header>

      {lowConfidence ? (
        <p className="teacher-question-card__flag">
          Low extraction confidence ({Math.round((item.confidence ?? 0) * 100)}%)
        </p>
      ) : null}

      {hasStepResults ? (
        <StepwiseMarkingPanel steps={item.stepResults ?? []} />
      ) : null}

      {item.strengths?.length ? (
        <ul className="teacher-question-card__strengths">
          {item.strengths.map((strength) => (
            <li key={strength}>
              <CorrectorMathText mode="inline" text={strength} />
            </li>
          ))}
        </ul>
      ) : null}

      {gapAreas.length ? (
        <div className="teacher-question-card__gaps">
          {item.conceptualWeaknesses?.map((weakness, index) => (
            <span
              className={`teacher-question-card__gap severity-badge ${severityClass(weakness.severity)}`}
              key={`${weakness.area}-${index}`}
            >
              {weakness.area}
            </span>
          ))}
        </div>
      ) : null}

      {item.markingRationale || item.studentWork || item.prompt ? (
        <button
          className="teacher-inline-link teacher-question-card__toggle"
          onClick={() => setExpanded((value) => !value)}
          type="button"
        >
          {expanded ? 'Hide detail' : 'Show marking detail'}
        </button>
      ) : null}

      {expanded ? (
        <div className="teacher-question-card__detail">
          {item.markingRationale ? (
            <section>
              <h5>Rationale</h5>
              <CorrectorMathText text={item.markingRationale} />
            </section>
          ) : null}
          {item.prompt ? (
            <section>
              <h5>Problem</h5>
              <CorrectorMathText mode="block" text={item.prompt} />
            </section>
          ) : null}
          {item.studentWork ? (
            <section>
              <h5>Student work</h5>
              <CorrectorMathText mode="block" text={item.studentWork} />
            </section>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export default function TeacherGradingQuestionCards({
  items,
}: {
  items: TeacherGradingReportItem[];
}) {
  if (!items.length) return null;

  return (
    <section className="teacher-question-cards">
      <h3>Per-question breakdown</h3>
      <div className="teacher-question-cards__list">
        {sortByQuestionNumber(items).map((item) => (
          <TeacherQuestionCard item={item} key={item.questionNumber} />
        ))}
      </div>
    </section>
  );
}
