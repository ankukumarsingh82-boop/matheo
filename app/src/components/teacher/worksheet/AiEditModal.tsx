import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import MathText from '../../MathText';
import { aiEditWorksheetQuestion } from '../../../lib/queries';
import type { WorksheetQuestionSnapshot } from '../../../lib/worksheet/worksheet-document';

type AiEditModalProps = {
  classId: string;
  worksheetId: string;
  questionId: string;
  current: WorksheetQuestionSnapshot;
  onClose: () => void;
  onAccept: (suggested: WorksheetQuestionSnapshot, rationale?: string) => void;
};

export function formatAiEditError(error: unknown) {
  const response = (error as { response?: { data?: { error?: { message?: unknown } } } })?.response?.data;
  const message = String(response?.error?.message ?? (error as Error)?.message ?? 'AI edit failed').trim();
  const cleaned = message.replace(/^LLM_PROVIDER_NOT_CONFIGURED:\s*/i, '').trim();
  if (/LLM_PROVIDER_NOT_CONFIGURED|AZURE_OPENAI_NOT_CONFIGURED|Set AZURE_OPENAI_API_KEY/i.test(message)) {
    return cleaned || 'AI edit needs Azure OpenAI configured in .env. Restart the backend after adding keys.';
  }
  if (/fetch failed/i.test(message)) {
    return 'Could not reach Azure OpenAI. Try again.';
  }
  if (/empty (response|content|body)/i.test(message)) {
    return 'The model returned no text. Try again.';
  }
  return cleaned.replace(/^AI edit failed:\s*/i, '') || 'AI edit failed';
}

export default function AiEditModal({
  classId,
  worksheetId,
  questionId,
  current,
  onClose,
  onAccept,
}: AiEditModalProps) {
  const [instruction, setInstruction] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggested, setSuggested] = useState<WorksheetQuestionSnapshot | null>(null);
  const [rationale, setRationale] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const runAiEdit = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await aiEditWorksheetQuestion(classId, worksheetId, questionId, {
        instruction: instruction.trim() || undefined,
      });
      setSuggested({
        ...current,
        body: data.suggested.body,
        options: data.suggested.options ?? current.options,
        correctOption: data.suggested.correctOption ?? current.correctOption,
        answer: data.suggested.answer ?? current.answer,
        solutionSteps: data.suggested.solutionSteps ?? current.solutionSteps,
        marks: data.suggested.marks ?? current.marks,
      });
      setRationale(data.rationale ?? null);
    } catch (editError: unknown) {
      setError(formatAiEditError(editError));
    } finally {
      setLoading(false);
    }
  };

  return createPortal(
    <div
      className="ws-print-setup-backdrop"
      onClick={onClose}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
      role="presentation"
    >
      <div
        className="ws-print-setup-modal ws-ai-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-labelledby="ws-ai-modal-title"
      >
        <h3 className="ws-ai-modal__title" id="ws-ai-modal-title">
          AI Edit Question
        </h3>
        <p className="ws-ai-modal__hint">Describe how you want this question changed (optional).</p>
        <textarea
          className="ws-ai-modal__input"
          placeholder='e.g. "Make it easier" or "Use different numbers"'
          rows={2}
          value={instruction}
          onChange={(event) => setInstruction(event.target.value)}
        />
        <button
          className="ws-btn ws-btn--primary"
          disabled={loading}
          onClick={() => void runAiEdit()}
          type="button"
        >
          {loading ? 'Generating…' : suggested ? 'Regenerate' : 'Generate suggestion'}
        </button>
        {error ? <p className="ws-ai-modal__error">{error}</p> : null}

        <div className="ws-ai-modal__compare">
          <div className="ws-ai-modal__panel">
            <p className="ws-ai-modal__panel-label">Current</p>
            <div className="ws-ai-modal__panel-body">
              <MathText text={current.body} />
              {current.options?.length ? (
                <ul className="ws-options">
                  {current.options.map((option) => (
                    <li key={option.key}>
                      <span className="ws-options__key">{option.key})</span>{' '}
                      <MathText text={option.text} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
          {suggested ? (
            <div className="ws-ai-modal__panel ws-ai-modal__panel--suggested">
              <p className="ws-ai-modal__panel-label ws-ai-modal__panel-label--suggested">Suggested</p>
              <div className="ws-ai-modal__panel-body">
                <MathText text={suggested.body} />
                {suggested.options?.length ? (
                  <ul className="ws-options">
                    {suggested.options.map((option) => (
                      <li key={option.key}>
                        <span className="ws-options__key">{option.key})</span>{' '}
                        <MathText text={option.text} />
                      </li>
                    ))}
                  </ul>
                ) : null}
                {rationale ? <p className="ws-ai-modal__rationale">{rationale}</p> : null}
              </div>
            </div>
          ) : null}
        </div>

        <div className="ws-ai-modal__actions">
          <button className="ws-btn" onClick={onClose} type="button">
            Cancel
          </button>
          <button
            className="ws-btn ws-btn--primary"
            disabled={!suggested}
            onClick={() => suggested && onAccept(suggested, rationale ?? undefined)}
            type="button"
          >
            Accept
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
