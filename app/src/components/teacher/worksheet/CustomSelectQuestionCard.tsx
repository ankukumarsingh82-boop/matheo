import MathText from '../../MathText';
import AuthBlobImage from '../../AuthBlobImage';
import { parseWorksheetQuestionOptions } from '../../../lib/worksheet/parse-question-options';
import { parseCaseStudySubQuestions } from '../../../lib/worksheet/case-study-parts';
import { resolveCaseStudyStem } from '../../../lib/worksheet/case-study-display';
import type { KbBrowseQuestion } from '../../../lib/queries';

function formatGivenDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function CustomSelectQuestionCard({
  question,
  selected,
  onToggle,
}: {
  question: KbBrowseQuestion;
  selected: boolean;
  onToggle: () => void;
}) {
  const options = parseWorksheetQuestionOptions(
    question.options,
    question.body,
    question.questionType,
    question.questionType === 'mcq' ? 'MCQ' : undefined,
  );
  const subParts = parseCaseStudySubQuestions(question.subQuestions);
  const givenDate = formatGivenDate(question.lastUsedAt);
  const { stem, hideBody } = resolveCaseStudyStem(question.casePassage, question.body);

  return (
    <article className={`custom-select-card${selected ? ' is-selected' : ''}`}>
      <button className="custom-select-card__select" onClick={onToggle} type="button">
        <span className="custom-select-card__check" aria-hidden="true">
          {selected ? '✓' : ''}
        </span>
        <span className="custom-select-card__body">
          {question.usedInClass ? (
            <span className="custom-select-card__given">
              Given{givenDate ? ` · ${givenDate}` : ''}
            </span>
          ) : null}
          {stem ? (
            <div className={hideBody ? 'custom-select-card__passage' : 'custom-select-card__prompt'}>
              <MathText text={stem} />
            </div>
          ) : null}
          {question.diagrams?.length ? (
            <div className="ws-diagrams">
              {question.diagrams.map((diagram, index) => (
                <div className="ws-diagrams__item" key={`${diagram.diagramImageUrl}-${index}`}>
                  {diagram.label ? <p className="ws-diagrams__label">{diagram.label}</p> : null}
                  {diagram.diagramImageUrl ? (
                    <AuthBlobImage
                      alt={diagram.label ? `Diagram ${diagram.label}` : 'Question diagram'}
                      className="ws-diagram ws-diagram--image"
                      src={diagram.diagramImageUrl}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          {options?.length ? (
            <ul className="ws-options">
              {options.map((option) => (
                <li key={option.key}>
                  <span className="ws-options__key">{option.key})</span>{' '}
                  <MathText text={option.text} />
                </li>
              ))}
            </ul>
          ) : null}
          {subParts.length ? (
            <ul className="ws-case-study-parts">
              {subParts.map((part, index) => (
                <li className="ws-case-study-parts__item" key={`${part.questionNumber ?? index}`}>
                  <span className="ws-case-study-parts__label">{part.questionNumber ?? `(${index + 1})`}</span>
                  <span className="ws-case-study-parts__body">
                    <MathText text={part.body} />
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </span>
      </button>
    </article>
  );
}
