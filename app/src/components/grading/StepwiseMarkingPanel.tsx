import CorrectorMathText from '../CorrectorMathText';
import type { MarkingStepResult } from '../../types/grading';

const STATUS_LABEL: Record<MarkingStepResult['status'], string> = {
  AWARDED: 'Awarded',
  PARTIAL: 'Partial',
  DEDUCTED: 'Deducted',
  NOT_ATTEMPTED: 'Not attempted',
};

const STATUS_CLASS: Record<MarkingStepResult['status'], string> = {
  AWARDED: 'marking-step--awarded',
  PARTIAL: 'marking-step--partial',
  DEDUCTED: 'marking-step--deducted',
  NOT_ATTEMPTED: 'marking-step--missing',
};

export default function StepwiseMarkingPanel({
  steps,
}: {
  steps: MarkingStepResult[];
}) {
  if (!steps.length) return null;

  return (
    <section className="marking-steps">
      <h5>Marking evidence</h5>
      <ol className="marking-steps__list">
        {steps.map((step) => (
          <li className={`marking-step ${STATUS_CLASS[step.status]}`} key={step.stepId}>
            <div className="marking-step__head">
              <span className="marking-step__criterion">
                {step.order}. <CorrectorMathText mode="inline" text={step.criterion} />
              </span>
              <span className="marking-step__marks">
                {step.awardedMarks}/{step.maxMarks}
              </span>
            </div>
            <p className="marking-step__status">{STATUS_LABEL[step.status]}</p>
            {step.evidenceQuote && step.evidenceQuote !== '(none)' ? (
              <p className="marking-step__evidence">
                Evidence: <CorrectorMathText mode="inline" text={step.evidenceQuote} />
              </p>
            ) : null}
            {step.reason ? (
              <p className="marking-step__reason">
                <CorrectorMathText mode="inline" text={step.reason} />
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
