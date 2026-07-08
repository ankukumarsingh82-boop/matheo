import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiErrorMessage } from '../../../lib/api';
import MathText from '../../MathText';
import {
  fetchWorksheetPublishPrep,
  publishWorksheetWithMarks,
  type WorksheetPublishPrep,
} from '../../../lib/queries';

type PublishMarksModalProps = {
  classId: string;
  worksheetId: string;
  open: boolean;
  onClose: () => void;
  onPublished: () => void;
};

export default function PublishMarksModal({
  classId,
  worksheetId,
  open,
  onClose,
  onPublished,
}: PublishMarksModalProps) {
  const prep = useQuery({
    queryKey: ['worksheet-publish-prep', classId, worksheetId],
    queryFn: () => fetchWorksheetPublishPrep(classId, worksheetId),
    enabled: open && !!classId && !!worksheetId,
  });

  const [marksById, setMarksById] = useState<Record<string, number>>({});
  const [autoReleaseGrades, setAutoReleaseGrades] = useState(false);
  const [dueAt, setDueAt] = useState('');

  useEffect(() => {
    if (!prep.data) return;
    const next: Record<string, number> = {};
    for (const question of prep.data.questions) {
      next[question.id] = question.suggestedMarks;
    }
    setMarksById(next);
    setAutoReleaseGrades(false);
    setDueAt('');
  }, [prep.data]);

  const totalMarks = useMemo(
    () => Object.values(marksById).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0),
    [marksById],
  );

  const publish = useMutation({
    mutationFn: () =>
      publishWorksheetWithMarks(classId, worksheetId, {
        marks: Object.entries(marksById).map(([worksheetQuestionId, maxMarks]) => ({
          worksheetQuestionId,
          maxMarks,
        })),
        autoReleaseGrades,
        dueAt: dueAt || undefined,
      }),
    onSuccess: () => {
      onPublished();
      onClose();
    },
  });

  if (!open) return null;

  const data = prep.data as WorksheetPublishPrep | undefined;
  const prepError = prep.error ? apiErrorMessage(prep.error) : null;
  const publishError = publish.error ? apiErrorMessage(publish.error) : null;

  return createPortal(
    <div className="teacher-modal-backdrop" role="presentation">
      <div
        aria-labelledby="publish-marks-title"
        aria-modal="true"
        className="teacher-modal teacher-modal--wide"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="teacher-modal__header">
          <div>
            <h2 id="publish-marks-title">Confirm marks before publish</h2>
            <p className="teacher-muted">{data?.title ?? 'Loading worksheet…'}</p>
          </div>
          <button className="teacher-modal__close" onClick={onClose} type="button">×</button>
        </header>

        {prep.isLoading ? <div className="teacher-modal__body">Loading questions…</div> : null}
        {prepError ? (
          <div className="teacher-modal__body teacher-error">
            Could not load publish prep: {prepError}
          </div>
        ) : null}

        {publishError ? (
          <div className="teacher-modal__body teacher-error">
            Could not publish: {publishError}
          </div>
        ) : null}

        {data ? (
          <div className="teacher-modal__body">
            {data.needsAnswerKey ? (
              <div className="teacher-note-banner">
                Some questions lack answer keys. AI grading will run with lower confidence.
              </div>
            ) : null}

            <div className="publish-marks-summary">
              <strong>{data.questions.length} questions</strong>
              <span>{totalMarks} total marks</span>
            </div>

            <div className="publish-marks-list">
              {data.questions.map((question) => (
                <article className="publish-marks-row" key={question.id}>
                  <div className="publish-marks-row__copy">
                    <strong>{question.questionRef ?? `Q${question.position + 1}`}</strong>
                    <div className="publish-marks-row__prompt">
                      <MathText text={question.prompt} />
                    </div>
                  </div>
                  <label className="publish-marks-row__marks">
                    <span>Marks</span>
                    <input
                      min={0}
                      onChange={(event) =>
                        setMarksById((current) => ({
                          ...current,
                          [question.id]: Number(event.target.value),
                        }))
                      }
                      step={0.5}
                      type="number"
                      value={marksById[question.id] ?? question.suggestedMarks}
                    />
                  </label>
                </article>
              ))}
            </div>

            <label className="publish-marks-toggle">
              <input
                checked={autoReleaseGrades}
                onChange={(event) => setAutoReleaseGrades(event.target.checked)}
                type="checkbox"
              />
              Auto-release grades to students after AI grading
            </label>

            <label className="publish-marks-due">
              <span>Due date (optional)</span>
              <input onChange={(event) => setDueAt(event.target.value)} type="datetime-local" value={dueAt} />
            </label>
          </div>
        ) : null}

        <footer className="teacher-modal__footer">
          <button className="teacher-button teacher-button--ghost" onClick={onClose} type="button">
            Cancel
          </button>
          <button
            className="teacher-button"
            disabled={!data || publish.isPending}
            onClick={() => publish.mutate()}
            type="button"
          >
            {publish.isPending ? 'Publishing…' : 'Publish to class'}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
