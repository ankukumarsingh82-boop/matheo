import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiErrorMessage } from '../../../lib/api';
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

  const [note, setNote] = useState('');
  const [autoReleaseGrades, setAutoReleaseGrades] = useState(true);
  const [dueAt, setDueAt] = useState('');

  useEffect(() => {
    if (!prep.data) return;
    setNote('');
    setAutoReleaseGrades(true);
    setDueAt('');
  }, [prep.data]);

  const totalMarks = useMemo(
    () => (prep.data?.questions ?? []).reduce((sum, question) => sum + question.suggestedMarks, 0),
    [prep.data],
  );

  const publish = useMutation({
    mutationFn: () => {
      if (!prep.data) throw new Error('Publish prep is not ready');
      return publishWorksheetWithMarks(classId, worksheetId, {
        marks: prep.data.questions.map((question) => ({
          worksheetQuestionId: question.id,
          maxMarks: question.suggestedMarks,
        })),
        autoReleaseGrades,
        dueAt: dueAt || undefined,
        note: note.trim() || undefined,
      });
    },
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
        className="teacher-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="teacher-modal__header">
          <div>
            <h2 id="publish-marks-title">Publish to class</h2>
            <p className="teacher-muted">{data?.title ?? 'Loading worksheet…'}</p>
          </div>
          <button className="teacher-modal__close" onClick={onClose} type="button">×</button>
        </header>

        {prep.isLoading ? <div className="teacher-modal__body">Loading worksheet…</div> : null}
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

            <p className="teacher-muted publish-marks-hint">
              AI will grade each submission from the student&apos;s actual work and show evidence for every mark awarded or deducted.
            </p>

            <label className="publish-marks-note">
              <span>Note for students (optional)</span>
              <textarea
                onChange={(event) => setNote(event.target.value)}
                placeholder="Add a short note students will see with this homework"
                rows={3}
                value={note}
              />
            </label>

            <label className="publish-marks-toggle publish-marks-toggle--row">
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
