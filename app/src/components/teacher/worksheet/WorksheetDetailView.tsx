import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Send } from 'lucide-react';
import { apiErrorMessage } from '../../../lib/api';
import type { WorksheetDraft } from '../../../lib/queries';
import { updateClassWorksheet } from '../../../lib/queries';
import PublishMarksModal from './PublishMarksModal';
import { toast } from '../../Toast';
import type { WorksheetDocument, WorksheetSection } from '../../../lib/worksheet/worksheet-document';
import { removeQuestionFromDocument } from '../../../lib/worksheet/worksheet-document';
import type { WorksheetPaperPreset } from '../../../lib/worksheet/worksheet-export';
import {
  documentToSectionMetadata,
  documentToWorksheetQuestions,
  toWorksheetDocument,
} from '../../../lib/worksheet/to-worksheet-document';
import WorksheetActionBar from './WorksheetActionBar';
import WorksheetHeader from './WorksheetHeader';
import WorksheetSectionBlock, { applyQuestionPatch } from './WorksheetSectionBlock';
import { applyAiSuggestion } from './WorksheetQuestionCard';
import AuthBlobImage from '../../AuthBlobImage';
import { formatPageAssetCaption } from '../../../lib/worksheet/format-crop-confidence';
import '../../../styles/worksheet-ui.css';

type WorksheetDetailViewProps = {
  classId: string;
  worksheet: WorksheetDraft;
  onBack?: () => void;
  onSaved?: (worksheet: WorksheetDraft) => void;
  onPublished?: () => void;
};

function draftQuestionCount(doc: WorksheetDocument): number {
  return doc.sections.reduce((sum, section) => sum + section.questions.length, 0);
}

function draftTotalPoints(doc: WorksheetDocument): number {
  return doc.sections.reduce(
    (sum, section) =>
      sum + section.questions.reduce((sectionSum, question) => sectionSum + (question.marks ?? 0), 0),
    0,
  );
}

export default function WorksheetDetailView({
  classId,
  worksheet: initialWorksheet,
  onBack,
  onSaved,
  onPublished,
}: WorksheetDetailViewProps) {
  const navigate = useNavigate();
  const [worksheet, setWorksheet] = useState(initialWorksheet);
  const [doc, setDoc] = useState<WorksheetDocument>(() => toWorksheetDocument(initialWorksheet));
  const [draft, setDraft] = useState<WorksheetDocument>(() => toWorksheetDocument(initialWorksheet));
  const [isEditing, setIsEditing] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paperPreset, setPaperPreset] = useState<WorksheetPaperPreset>('assignment');
  const [publishOpen, setPublishOpen] = useState(false);

  const canMutate = worksheet.status === 'DRAFT' || worksheet.status === 'READY';

  useEffect(() => {
    const nextDoc = toWorksheetDocument(initialWorksheet);
    setWorksheet(initialWorksheet);
    setDoc(nextDoc);
    setDraft(nextDoc);
    setEditingQuestionId(null);
  }, [initialWorksheet]);

  useEffect(() => {
    if (!publishOpen) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [publishOpen]);

  const metadata = (worksheet.metadata ?? {}) as Record<string, unknown>;
  const validation = metadata.validation as
    | { warnings?: string[]; passed?: boolean }
    | undefined;
  const gapWarnings = validation?.warnings ?? [];
  const coverage = Array.isArray(metadata.coverageReport)
    ? (metadata.coverageReport as Array<{ concept: string; planned: number; actual: number }>)
    : [];
  const isQuick = metadata.mode === 'quick';
  const isUpload = metadata.mode === 'upload';
  const questionPaperOcr = metadata.questionPaperOcr as
    | { text?: string; confidence?: number | null }
    | undefined;
  const pageAssets = Array.isArray(metadata.pageAssets)
    ? (metadata.pageAssets as Array<{
        id: string;
        type?: string;
        page?: number;
        confidence?: number;
        lowConfidence?: boolean;
        figLabel?: string | null;
        caption?: string | null;
        imageUrl?: string | null;
      }>).filter((asset) => Boolean(asset?.id && asset?.imageUrl))
    : [];

  const itemCount = draftQuestionCount(draft);
  const totalPoints = draftTotalPoints(draft);

  const persistDraft = useCallback(
    async (
      nextDraft: WorksheetDocument,
      options?: { openPublish?: boolean; clearQuestionEdit?: boolean },
    ) => {
      setSaving(true);
      setError(null);
      try {
        const sections = documentToSectionMetadata(nextDraft);
        const questions = documentToWorksheetQuestions(nextDraft);
        const updated = await updateClassWorksheet(classId, worksheet.id, {
          title: nextDraft.title,
          instructions: nextDraft.instructions,
          questions,
          metadata: {
            ...metadata,
            sections,
            summary: {
              sectionCount: nextDraft.sections.length,
              itemCount: draftQuestionCount(nextDraft),
              totalPoints: draftTotalPoints(nextDraft),
            },
          },
        });
        const savedDoc = toWorksheetDocument(updated);
        setWorksheet(updated);
        setDoc(savedDoc);
        setDraft(savedDoc);
        setIsEditing(false);
        if (options?.clearQuestionEdit !== false) {
          setEditingQuestionId(null);
        }
        onSaved?.(updated);
        if (options?.openPublish) setPublishOpen(true);
        return updated;
      } catch (saveError) {
        setError(apiErrorMessage(saveError));
        throw saveError;
      } finally {
        setSaving(false);
      }
    },
    [classId, metadata, onSaved, worksheet.id],
  );

  const save = useCallback(
    async (options?: { openPublish?: boolean }) => {
      try {
        await persistDraft(draft, options);
      } catch {
        // Error already surfaced via setError.
      }
    },
    [draft, persistDraft],
  );

  const updateSection = (sectionIndex: number, patch: Partial<WorksheetSection>) => {
    setDraft((current) => ({
      ...current,
      sections: current.sections.map((section, index) =>
        index === sectionIndex ? { ...section, ...patch } : section,
      ),
    }));
  };

  const updateQuestion = (
    sectionIndex: number,
    questionIndex: number,
    patch: Partial<import('../../../lib/worksheet/worksheet-document').WorksheetQuestionSnapshot>,
  ) => {
    setDraft((current) => ({
      ...current,
      sections: current.sections.map((section, index) => {
        if (index !== sectionIndex) return section;
        return {
          ...section,
          questions: section.questions.map((question, qIndex) =>
            qIndex === questionIndex ? applyQuestionPatch(question, patch) : question,
          ),
        };
      }),
    }));
  };

  const reorderQuestion = (sectionIndex: number, from: number, to: number) => {
    setDraft((current) => ({
      ...current,
      sections: current.sections.map((section, index) => {
        if (index !== sectionIndex) return section;
        const questions = [...section.questions];
        const [moved] = questions.splice(from, 1);
        questions.splice(to, 0, moved);
        return {
          ...section,
          questions: questions.map((question, order) => ({ ...question, order })),
        };
      }),
    }));
  };

  const startEditQuestion = (questionId: string) => {
    if (editingQuestionId && editingQuestionId !== questionId) {
      const leave = window.confirm(
        'Discard edits on the other question and edit this one instead?',
      );
      if (!leave) return;
      // Restore other question from last saved doc before switching.
      setDraft(doc);
    }
    setEditingQuestionId(questionId);
  };

  const cancelEditQuestion = () => {
    setDraft(doc);
    setEditingQuestionId(null);
  };

  const saveEditQuestion = async () => {
    try {
      await persistDraft(draft, { clearQuestionEdit: true });
    } catch {
      // Keep editingQuestionId so the teacher can retry.
    }
  };

  const removeQuestion = async (sectionIndex: number, questionIndex: number) => {
    const previousDraft = draft;
    const previousDoc = doc;
    const previousWorksheet = worksheet;
    const removedId =
      draft.sections[sectionIndex]?.questions[questionIndex]?.id ?? null;
    const nextDraft = removeQuestionFromDocument(draft, sectionIndex, questionIndex);
    if (removedId && editingQuestionId === removedId) {
      setEditingQuestionId(null);
    }
    setDraft(nextDraft);
    try {
      await persistDraft(nextDraft, { clearQuestionEdit: true });
      toast('Question removed.', 'success');
    } catch {
      setDraft(previousDraft);
      setDoc(previousDoc);
      setWorksheet(previousWorksheet);
    }
  };

  const acceptAiSuggestion = async (
    sectionIndex: number,
    questionIndex: number,
    suggested: import('../../../lib/worksheet/worksheet-document').WorksheetQuestionSnapshot,
  ) => {
    const nextDraft = (() => {
      const sections = draft.sections.map((section, index) => {
        if (index !== sectionIndex) return section;
        return {
          ...section,
          questions: section.questions.map((question, qIndex) =>
            qIndex === questionIndex ? applyAiSuggestion(question, suggested) : question,
          ),
        };
      });
      return { ...draft, sections };
    })();

    setDraft(nextDraft);
    try {
      await persistDraft(nextDraft);
    } catch {
      // Error already surfaced.
    }
  };

  let questionOffset = 1;
  const subtitle = useMemo(
    () => [worksheet.bookLabel, worksheet.chapterLabel].filter(Boolean).join(' · '),
    [worksheet.bookLabel, worksheet.chapterLabel],
  );

  return (
    <section className="teacher-panel teacher-stack ws-detail">
      <div className="teacher-panel-header">
        <div>
          {onBack ? (
            <button className="teacher-button secondary" onClick={onBack} type="button">
              ← Back
            </button>
          ) : null}
          <div className="teacher-eyebrow">{isQuick ? 'Quick worksheet' : 'Uploaded worksheet'}</div>
          {subtitle ? <p className="teacher-muted">{subtitle}</p> : null}
        </div>
      </div>

      {error ? <div className="stitch-inline-note stitch-inline-note--warning">{error}</div> : null}

      {isUpload && questionPaperOcr?.text ? (
        <details className="stitch-inline-note">
          <summary>View extracted OCR source text</summary>
          <pre className="ws-ocr-preview">{questionPaperOcr.text.slice(0, 4000)}</pre>
        </details>
      ) : null}

      {isQuick && gapWarnings.length ? (
        <div className="ws-gap-report stitch-inline-note stitch-inline-note--warning">
          <strong>Question availability</strong>
          <ul className="ws-gap-report__list">
            {gapWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {isQuick && !itemCount ? (
        <div className="topics-empty">
          No questions are available in the database for the selected chapters and section types.
          Adjust your chapter selection or section configuration and generate again.
        </div>
      ) : null}

      <div className="ws-summary-bar">
        <span>
          <strong>{draft.sections.length}</strong> Sections
        </span>
        <span>
          <strong>{itemCount}</strong> Items
        </span>
        <span>
          <strong>{totalPoints}</strong> Points
        </span>
      </div>

      <WorksheetHeader
        canEdit={canMutate}
        classLevel={draft.classLevel}
        isEditing={isEditing}
        onCancel={() => {
          setDraft(doc);
          setIsEditing(false);
          setEditingQuestionId(null);
        }}
        onEdit={() => {
          if (!canMutate) return;
          setEditingQuestionId(null);
          setIsEditing(true);
        }}
        onSave={() => void save()}
        onTitleChange={(title) => setDraft((current) => ({ ...current, title }))}
        saving={saving}
        subject={draft.subject}
        title={draft.title}
      />

      {(draft.instructions || isEditing) && (
        <div className="ws-instructions">
          {isEditing ? (
            <textarea
              rows={2}
              value={draft.instructions ?? ''}
              onChange={(event) =>
                setDraft((current) => ({ ...current, instructions: event.target.value }))
              }
            />
          ) : (
            <p>{draft.instructions}</p>
          )}
        </div>
      )}

      {isUpload && pageAssets.length ? (
        <div className="ws-page-assets">
          <strong>Page figures</strong>
          <p className="teacher-muted">
            Crops from the paper. Use “From paper” on a question to attach or reassign.
          </p>
          <div className="ws-page-assets__grid">
            {pageAssets.map((asset) => (
              <div className="ws-page-assets__item" key={asset.id}>
                <AuthBlobImage
                  alt={asset.figLabel || asset.caption || 'Paper figure'}
                  src={asset.imageUrl!}
                />
                <span>{formatPageAssetCaption(asset)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="ws-detail">
        {draft.sections.map((section, sectionIndex) => {
          const start = questionOffset;
          questionOffset += section.questions.length;
          return (
            <WorksheetSectionBlock
              canMutate={canMutate}
              classId={classId}
              editingQuestionId={editingQuestionId}
              globalEditing={isEditing}
              key={section.id}
              onAiAccept={(questionIndex, suggested) =>
                void acceptAiSuggestion(sectionIndex, questionIndex, suggested)
              }
              onCancelEditQuestion={cancelEditQuestion}
              onQuestionChange={(questionIndex, patch) =>
                updateQuestion(sectionIndex, questionIndex, patch)
              }
              onRemoveQuestion={(questionIndex) =>
                void removeQuestion(sectionIndex, questionIndex)
              }
              onReorder={(from, to) => reorderQuestion(sectionIndex, from, to)}
              onSaveEditQuestion={() => void saveEditQuestion()}
              onSectionChange={(patch) => updateSection(sectionIndex, patch)}
              onStartEditQuestion={startEditQuestion}
              pageAssets={pageAssets}
              saving={saving}
              section={section}
              startQuestionNumber={start}
              worksheetId={worksheet.id}
            />
          );
        })}
      </div>

      {isQuick && coverage.length ? (
        <aside className="ws-coverage">
          <strong>Concept coverage</strong>
          {coverage.map((row) => (
            <div className="ws-coverage__row" key={row.concept}>
              <span>{row.concept}</span>
              <span className="teacher-muted">{`${row.actual}/${row.planned}`}</span>
            </div>
          ))}
        </aside>
      ) : null}

      <WorksheetActionBar
        classId={classId}
        classLabel={doc.classLevel}
        onPaperPresetChange={setPaperPreset}
        paperPreset={paperPreset}
        subject={doc.subject}
        worksheetId={worksheet.id}
        worksheetTitle={doc.title}
      />

      <section className="ws-publish-section">
        <div>
          <h3 className="ws-publish-section__title">Ready to publish?</h3>
          <p className="ws-publish-section__hint">
            Students will receive this worksheet as a class assignment. Adjust marks above, then set a note, due date, and auto-release.
          </p>
        </div>
        <button
          className="teacher-button"
          disabled={saving || !itemCount}
          onClick={() => void save({ openPublish: true })}
          type="button"
        >
          <Send size={16} />
          Publish to class
        </button>
      </section>

      <PublishMarksModal
        classId={classId}
        onClose={() => setPublishOpen(false)}
        onPublished={() => {
          toast('Worksheet published to class.', 'success');
          onPublished?.();
          navigate(`/app/teacher/classes/${classId}`);
        }}
        open={publishOpen}
        worksheetId={worksheet.id}
      />
    </section>
  );
}
