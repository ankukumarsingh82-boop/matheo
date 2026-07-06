import { useState } from 'react';
import MathText from '../../MathText';
import AiEditModal from './AiEditModal';
import type {
  WorksheetQuestionItem,
  WorksheetQuestionSnapshot,
} from '../../../lib/worksheet/worksheet-document';
import { displayQuestionContent } from '../../../lib/worksheet/worksheet-document';

type WorksheetQuestionCardProps = {
  classId: string;
  worksheetId: string;
  item: WorksheetQuestionItem;
  number: number;
  isEditing: boolean;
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
  onChange,
  onAiAccept,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
}: WorksheetQuestionCardProps) {
  const content = displayQuestionContent(item);
  const [aiOpen, setAiOpen] = useState(false);

  return (
    <>
      <article className="ws-question-card">
        <div className="ws-question-card__head">
          <p className="ws-question-card__body">
            {number}.{' '}
            {isEditing ? (
              <textarea
                rows={3}
                value={content.body}
                onChange={(event) => onChange({ body: event.target.value })}
              />
            ) : (
              <span style={{ fontWeight: 400 }}>
                <MathText text={content.body} />
              </span>
            )}
            <span className="ws-question-card__marks">[{item.marks}]</span>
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

        {content.options && content.options.length > 0 ? (
          <ul className="ws-options">
            {content.options.map((option, optionIndex) => (
              <li key={option.key}>
                {isEditing ? (
                  <div className="ws-options__edit">
                    <span className="ws-options__key">{option.key})</span>
                    <input
                      value={option.text}
                      onChange={(event) => {
                        const next = [...(content.options ?? [])];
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

        <div className="ws-question-card__meta">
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
