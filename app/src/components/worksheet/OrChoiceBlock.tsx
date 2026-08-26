import MathText from '../MathText';
import {
  buildOrChoiceDisplay,
  type OrChoiceBranch,
} from '../../lib/worksheet/or-choice-display';

export default function OrChoiceBlock({
  body,
  orBranches,
}: {
  body?: string;
  orBranches?: OrChoiceBranch[];
}) {
  const display = buildOrChoiceDisplay(body, orBranches);
  if (!display) return <MathText text={body ?? ''} />;
  return (
    <span className="ws-or-choice">
      {display.stem ? (
        <span className="ws-or-choice__stem">
          <MathText text={display.stem} />
        </span>
      ) : null}
      <span className="ws-or-choice__branch">
        <strong>({display.branches[0].label}) </strong>
        <MathText text={display.branches[0].text} />
      </span>
      <span aria-label="or" className="ws-or-choice__divider">
        <span>OR</span>
      </span>
      <span className="ws-or-choice__branch">
        <strong>({display.branches[1].label}) </strong>
        <MathText text={display.branches[1].text} />
      </span>
    </span>
  );
}
