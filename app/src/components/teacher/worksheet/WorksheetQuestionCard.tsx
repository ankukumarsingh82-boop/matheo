import { useMemo, useState } from 'react';
import MathText from '../../MathText';
import DiagramSvg from '../../worksheet/DiagramSvg';
import AiEditModal from './AiEditModal';
import { parseMcqBody, stripLeadingQuestionNumber } from '../../../lib/worksheet/mcq-body-parser';
import {
  displayQuestionContent,
  type WorksheetQuestionItem,
  type WorksheetQuestionSnapshot,
} from '../../../lib/worksheet/worksheet-document';

type WorksheetQuestionCardProps = {
  classId: string;
  worksheetId: string;
  item: WorksheetQuestionItem;
  number: number;
  isEditing: boolean;
  showPassage?: boolean;
  onChange: (patch: Partial<WorksheetQuestionSnapshot>) => void;
  onAiAccept: (suggested: WorksheetQuestionSnapshot) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
};

export default function WorksheetQuestionCard({
  classId,
  worksheetId,
  item,
  number,
  isEditing,
  showPassage = true,
  onChange,
  onAiAccept,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
}: WorksheetQuestionCardProps) {
  const content = displayQuestionContent(item);
  const [aiOpen, setAiOpen] = useState(false);
  const { displayBody, displayOptions } = useMemo(() => {
    const parsedFallback =
      !content.options?.length || /\\qquad/i.test(content.body)
        ? parseMcqBody(content.body)
        : null;
    return {
      displayBody: stripLeadingQuestionNumber(
        parsedFallback?.stem?.trim() || content.body,
        content.meta.originalQuestionNumber,
      ),
      displayOptions: content.options?.length ? content.options : parsedFallback?.options,
    };
  }, [content.body, content.meta.originalQuestionNumber, content.options]);
  const confidence = content.meta.extractionConfidence;
  const validationIssues = content.meta.validationIssues ?? [];
  const showLowConfidenceBadge =
    typeof confidence === 'number' && confidence < 0.8;
  const reviewTitle = [
    typeof confidence === 'number' ? `Extraction confidence ${Math.round(confidence * 100)}%` : null,
    validationIssues.length ? validationIssues.join('; ') : null,
  ]
    .filter(Boolean)
    .join(' — ');

  return (
    <>
      <article className="ws-question-card">
        {showPassage && content.meta.passage ? (
          <p className="ws-question-card__passage">
            <MathText text={content.meta.passage} />
          </p>
        ) : null}
        <div className="ws-question-card__head">
          <p className="ws-question-card__body">
            {content.meta.originalQuestionNumber
              ? `${content.meta.originalQuestionNumber}. `
              : `${number}. `}
            {isEditing ? (
              <textarea
                rows={3}
                value={content.body}
                onChange={(event) => onChange({ body: event.target.value })}
              />
            ) : content.body ? (
              <span style={{ fontWeight: 400 }}>
                <MathText text={displayBody} />
              </span>
            ) : null}
            <label className="ws-question-card__marks" title="Marks for this question">
              <span className="ws-question-card__marks-bracket">[</span>
              <input
                aria-label={`Marks for question ${number}`}
                className="ws-question-card__marks-input"
                min={0}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  onChange({ marks: Number.isFinite(next) ? next : 0 });
                }}
                step={0.5}
                type="number"
                value={item.marks}
              />
              <span className="ws-question-card__marks-bracket">]</span>
            </label>
          </p>
          {isEditing ? (
            <div className="ws-question-card__reorder">
              <button disabled={!canMoveUp} onClick={onMoveUp} type="button">
                ↑
              </button>
              <button disabled={!canMoveDown} onClick={onMoveDown} type="button">
                ↓
              </button>
            </div>
          ) : null}
        </div>

        {content.meta.diagrams && content.meta.diagrams.length > 0 ? (
          <div className="ws-diagrams">
            {content.meta.diagrams.map((diagram, index) => (
              <div className="ws-diagrams__item" key={`${diagram.label ?? 'd'}-${index}`}>
                {diagram.label ? (
                  <p className="ws-diagrams__label">{diagram.label}</p>
                ) : null}
                {diagram.diagramSvg ? (
                  <DiagramSvg
                    className="ws-diagram ws-diagram--card"
                    svg={diagram.diagramSvg}
                    title={
                      diagram.diagramVerifyStatus === 'failed'
                        ? 'Generated diagram may not match the source figure'
                        : undefined
                    }
                  />
                ) : (
                  <pre className="ws-diagram ws-diagram--text">{diagram.diagramText}</pre>
                )}
              </div>
            ))}
          </div>
        ) : content.meta.diagramSvg ? (
          <DiagramSvg
            className="ws-diagram ws-diagram--card"
            svg={content.meta.diagramSvg}
            title={
              content.meta.diagramVerifyStatus === 'failed'
                ? 'Generated diagram may not match the source figure'
                : undefined
            }
          />
        ) : content.meta.diagramText ? (
          <pre className="ws-diagram ws-diagram--text">{content.meta.diagramText}</pre>
        ) : null}

        {displayOptions && displayOptions.length > 0 ? (
          <ul className="ws-options">
            {displayOptions.map((option, optionIndex) => (
              <li key={option.key}>
                {isEditing ? (
                  <div className="ws-options__edit">
                    <span className="ws-options__key">{option.key})</span>
                    <input
                      value={option.text}
                      onChange={(event) => {
                        const next = [...(content.options ?? displayOptions ?? [])];
                        next[optionIndex] = { ...option, text: event.target.value };
                        onChange({ options: next });
                      }}
                    />
                  </div>
                ) : (
                  <>
                    <span className="ws-options__key">{option.key})</span>{' '}
                    <MathText text={option.text} />
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : null}

        {!isEditing && content.subParts && content.subParts.length > 0 ? (
          <ul className="ws-case-study-parts">
            {content.subParts.map((part, partIndex) => (
              <li className="ws-case-study-parts__item" key={`${part.questionNumber ?? partIndex}-${partIndex}`}>
                <span className="ws-case-study-parts__label">
                  {part.questionNumber ?? `(${partIndex + 1})`}
                </span>
                <span className="ws-case-study-parts__body">
                  <MathText text={part.body} />
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="ws-question-card__meta">
          {showLowConfidenceBadge || validationIssues.length ? (
            <span
              className="ws-question-card__confidence-badge"
              title={reviewTitle || 'Review suggested — check extraction against source'}
            >
              Review suggested
            </span>
          ) : null}
          <button className="ws-ai-edit-btn" onClick={() => setAiOpen(true)} type="button">
            <span aria-hidden>✦</span> AI Edit
          </button>
          <span className="ws-question-card__meta-type">
            {content.questionType.replace(/_/g, ' ')} · {item.source}
          </span>
        </div>
      </article>

      {aiOpen ? (
        <AiEditModal
          classId={classId}
          current={content}
          onAccept={(suggested) => {
            onAiAccept(suggested);
            setAiOpen(false);
          }}
          onClose={() => setAiOpen(false)}
          questionId={item.id}
          worksheetId={worksheetId}
        />
      ) : null}
    </>
  );
}

export function applyQuestionPatch(
  item: WorksheetQuestionItem,
  patch: Partial<WorksheetQuestionSnapshot>,
): WorksheetQuestionItem {
  const base = item.editedContent ?? item.originalContent;
  return {
    ...item,
    ...(typeof patch.marks === 'number' ? { marks: patch.marks } : null),
    editedContent: { ...base, ...patch },
  };
}

export function applyAiSuggestion(
  item: WorksheetQuestionItem,
  suggested: WorksheetQuestionSnapshot,
): WorksheetQuestionItem {
  return {
    ...item,
    editedContent: { ...suggested, id: item.id, source: item.source },
  };
}
