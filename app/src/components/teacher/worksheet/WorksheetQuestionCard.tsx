import { useMemo, useRef, useState } from 'react';
import { Camera, ImagePlus, Pencil, Trash2 } from 'lucide-react';
import MathText from '../../MathText';
import DiagramSvg from '../../worksheet/DiagramSvg';
import AiEditModal, { formatAiEditError } from './AiEditModal';
import {
  applyAssertionReasonOptions,
  isAssertionReasonBody,
  latexFragmentLooksDamaged,
  mcqBoundaryOptionsAreReliable,
  mcqOptionsLookTruncated,
  parseMcqBody,
  sanitizeMcqFragment,
  sanitizeMcqStem,
  stripLeadingQuestionNumber,
  stripMcqOptionsFromPrompt,
} from '../../../lib/worksheet/mcq-body-parser';
import { extractMcqOptionsFromBody } from '../../../lib/worksheet/parse-question-options';
import {
  displayQuestionContent,
  type WorksheetQuestionItem,
  type WorksheetQuestionMeta,
  type WorksheetQuestionOption,
  type WorksheetQuestionSnapshot,
} from '../../../lib/worksheet/worksheet-document';
import {
  aiEditWorksheetQuestion,
  attachWorksheetQuestionDiagramAsset,
  removeWorksheetQuestionDiagram,
  uploadWorksheetQuestionDiagram,
} from '../../../lib/queries';
import { CORRECT_PRINT_INSTRUCTION } from '../../../lib/worksheet/correct-print';
import AuthBlobImage from '../../AuthBlobImage';
import { formatPageAssetCaption } from '../../../lib/worksheet/format-crop-confidence';
import { commitMarksInput, isPersistedQuestionId, parseMarksInput } from '../../../lib/worksheet/parse-marks-input';

export type WorksheetPageAsset = {
  id: string;
  type?: string;
  page?: number;
  confidence?: number;
  lowConfidence?: boolean;
  figLabel?: string | null;
  caption?: string | null;
  imageUrl?: string | null;
};

type WorksheetQuestionCardProps = {
  classId: string;
  worksheetId: string;
  item: WorksheetQuestionItem;
  number: number;
  /** Body/options editable (global header Edit or this card’s per-question Edit). */
  isEditing: boolean;
  /** Header Edit mode — shows ↑↓ reorder. */
  globalEditing: boolean;
  /** DRAFT | READY — show Edit / Trash / card Save·Cancel. */
  canMutate: boolean;
  saving?: boolean;
  showPassage?: boolean;
  pageAssets?: WorksheetPageAsset[];
  onChange: (patch: Partial<WorksheetQuestionSnapshot>) => void;
  onMarksCommit?: (marks: number) => void;
  onAiAccept: (suggested: WorksheetQuestionSnapshot) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onStartEdit?: () => void;
  onSaveEdit?: () => void;
  onCancelEdit?: () => void;
  onRemove?: () => void;
};

function metaFromQuestionPayload(meta: Record<string, unknown> | null | undefined): Partial<WorksheetQuestionMeta> {
  const source = meta ?? {};
  const diagrams = Array.isArray(source.diagrams)
    ? source.diagrams
        .map((raw) => {
          const diagram = (raw ?? {}) as Record<string, unknown>;
          const diagramText =
            typeof diagram.diagramText === 'string' ? diagram.diagramText.trim() : '';
          const diagramSvg =
            typeof diagram.diagramSvg === 'string' && diagram.diagramSvg.trim()
              ? diagram.diagramSvg
              : null;
          const diagramImageUrl =
            typeof diagram.diagramImageUrl === 'string' && diagram.diagramImageUrl.trim()
              ? diagram.diagramImageUrl.trim()
              : null;
          if (!diagramText && !diagramSvg && !diagramImageUrl) return null;
          const status = diagram.diagramVerifyStatus;
          const diagramVerifyStatus: 'matched' | 'failed' | 'skipped' =
            status === 'matched' || status === 'failed' || status === 'skipped'
              ? status
              : 'skipped';
          return {
            label:
              typeof diagram.label === 'string' && diagram.label.trim()
                ? diagram.label.trim()
                : null,
            diagramText: diagramText || undefined,
            diagramSvg,
            diagramImageUrl,
            diagramVerifyStatus,
            assetId:
              typeof diagram.assetId === 'string' && diagram.assetId.trim()
                ? diagram.assetId.trim()
                : null,
            lowConfidence: Boolean(diagram.lowConfidence),
          };
        })
        .filter((diagram): diagram is NonNullable<typeof diagram> => diagram != null)
    : undefined;

  return {
    needsDiagram: Boolean(source.needsDiagram),
    diagramImageUrls: Array.isArray(source.diagramImageUrls)
      ? source.diagramImageUrls.map(String).map((url) => url.trim()).filter(Boolean)
      : [],
    diagrams,
  };
}

export default function WorksheetQuestionCard({
  classId,
  worksheetId,
  item,
  number,
  isEditing,
  globalEditing,
  canMutate,
  saving = false,
  showPassage = true,
  pageAssets = [],
  onChange,
  onMarksCommit,
  onAiAccept,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onRemove,
}: WorksheetQuestionCardProps) {
  const content = displayQuestionContent(item);
  const [aiOpen, setAiOpen] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [correctError, setCorrectError] = useState<string | null>(null);
  const [marksFocused, setMarksFocused] = useState(false);
  const [marksDraft, setMarksDraft] = useState(String(item.marks));
  const [diagramBusy, setDiagramBusy] = useState(false);
  const [diagramError, setDiagramError] = useState<string | null>(null);
  const [activePartIndex, setActivePartIndex] = useState<number | undefined>(undefined);
  const [trayOpen, setTrayOpen] = useState(false);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const { displayBody, displayOptions } = useMemo(() => {
    const stored = content.options ?? [];
    const assertionReason = applyAssertionReasonOptions(content.body);
    if (assertionReason) {
      return {
        displayBody: stripLeadingQuestionNumber(
          assertionReason.stem,
          content.meta.originalQuestionNumber,
        ),
        displayOptions: assertionReason.options.map((option) => ({
          key: option.key,
          text: option.text,
        })),
      };
    }

    const bodyHasQquad = /\\qquad/i.test(content.body);
    const storedDamaged =
      stored.length > 0 &&
      (mcqOptionsLookTruncated(stored) ||
        stored.some(
          (option) =>
            /^\\[\s(]/.test(option.text.trim()) ||
            /\\[()]/.test(option.text) ||
            // Legacy rows stored as `} -x \le -7` must be re-derived from body.
            latexFragmentLooksDamaged(option.text),
        ));

    const parsedFallback =
      !stored.length || bodyHasQquad || storedDamaged
        ? parseMcqBody(content.body)
        : null;
    const boundaryFallback =
      (!parsedFallback?.options.length && (!stored.length || storedDamaged || bodyHasQquad))
        ? extractMcqOptionsFromBody(content.body)
        : [];

    const preferParsed =
      (bodyHasQquad || storedDamaged) &&
      (parsedFallback?.options?.length ?? 0) >= 2 &&
      !mcqOptionsLookTruncated(parsedFallback!.options);

    let options: WorksheetQuestionOption[] | undefined;
    if (preferParsed) {
      options = parsedFallback!.options;
    } else if (stored.length && !storedDamaged && !bodyHasQquad) {
      options = stored;
    } else if (parsedFallback?.options?.length) {
      options = parsedFallback.options;
    } else if (mcqBoundaryOptionsAreReliable(boundaryFallback, content.body)) {
      options = boundaryFallback;
    } else if (stored.length) {
      options = stored;
    }

    const sanitizedOptions = options?.map((option) => ({
      key: option.key,
      text: sanitizeMcqFragment(option.text),
    }));

    let bodyCandidate =
      (preferParsed || storedDamaged || bodyHasQquad
        ? parsedFallback?.stem?.trim()
        : null) ||
      parsedFallback?.stem?.trim() ||
      content.body;

    if (sanitizedOptions && sanitizedOptions.length >= 2) {
      const stripped = stripMcqOptionsFromPrompt(content.body, sanitizedOptions);
      if (stripped?.trim() && !/\\qquad/i.test(stripped)) {
        bodyCandidate = stripped;
      } else if (parsedFallback?.stem?.trim()) {
        bodyCandidate = parsedFallback.stem;
      } else {
        // Last resort: cut at first \qquad so options never stay in the stem.
        const cut = content.body.search(/\\qquad/i);
        if (cut >= 0) {
          bodyCandidate = content.body.slice(0, cut).trim() || bodyCandidate;
        }
      }
      bodyCandidate = sanitizeMcqStem(bodyCandidate);
    }

    return {
      displayBody: stripLeadingQuestionNumber(
        sanitizeMcqStem(bodyCandidate),
        content.meta.originalQuestionNumber,
      ),
      displayOptions: sanitizedOptions,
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

  const diagramImageUrls = content.meta.diagramImageUrls ?? [];
  const hasDiagramParts = Boolean(content.meta.diagrams && content.meta.diagrams.length > 0);
  const hasFigureUrl = Boolean(
    diagramImageUrls[0] ||
      content.meta.diagrams?.some((diagram) => Boolean(diagram.diagramImageUrl)),
  );
  const hasSingleDiagramImage = Boolean(diagramImageUrls[0]) && !hasDiagramParts;

  const applyMetaPatch = (patch: Partial<WorksheetQuestionMeta>) => {
    onChange({ meta: { ...content.meta, ...patch } });
  };

  const uploadDiagram = async (file: File, partIndex?: number) => {
    setDiagramBusy(true);
    setDiagramError(null);
    try {
      const result = await uploadWorksheetQuestionDiagram(classId, worksheetId, item.id, file, {
        partIndex,
      });
      const questionMeta = (result.question.metadata ?? {}) as Record<string, unknown>;
      applyMetaPatch({
        ...metaFromQuestionPayload(questionMeta),
        diagramImageUrls: result.diagramImageUrls,
      });
    } catch (error) {
      setDiagramError(error instanceof Error ? error.message : 'Could not upload diagram.');
    } finally {
      setDiagramBusy(false);
      setActivePartIndex(undefined);
    }
  };

  const removeDiagram = async (partIndex?: number) => {
    setDiagramBusy(true);
    setDiagramError(null);
    try {
      const result = await removeWorksheetQuestionDiagram(classId, worksheetId, item.id, {
        partIndex,
      });
      const questionMeta = (result.question.metadata ?? {}) as Record<string, unknown>;
      applyMetaPatch({
        ...metaFromQuestionPayload(questionMeta),
        diagramImageUrls: result.diagramImageUrls,
      });
    } catch (error) {
      setDiagramError(error instanceof Error ? error.message : 'Could not remove diagram.');
    } finally {
      setDiagramBusy(false);
    }
  };

  const attachFromAsset = async (assetId: string, partIndex?: number) => {
    setDiagramBusy(true);
    setDiagramError(null);
    try {
      const result = await attachWorksheetQuestionDiagramAsset(classId, worksheetId, item.id, {
        assetId,
        partIndex,
      });
      const questionMeta = (result.question.metadata ?? {}) as Record<string, unknown>;
      applyMetaPatch({
        ...metaFromQuestionPayload(questionMeta),
        diagramImageUrls: result.diagramImageUrls,
      });
      setTrayOpen(false);
    } catch (error) {
      setDiagramError(error instanceof Error ? error.message : 'Could not attach figure.');
    } finally {
      setDiagramBusy(false);
    }
  };

  const openPicker = (mode: 'gallery' | 'camera', partIndex?: number) => {
    setActivePartIndex(partIndex);
    const target = mode === 'camera' ? cameraInputRef.current : galleryInputRef.current;
    target?.click();
  };

  const usablePageAssets = pageAssets.filter((asset) => Boolean(asset.imageUrl));

  const renderAttachChips = (partIndex?: number, hasImage = false) => (
    <div className="ws-diagram-attach__chips">
      <button
        className="teacher-upload-chip"
        disabled={diagramBusy}
        onClick={() => openPicker('camera', partIndex)}
        type="button"
      >
        <Camera size={14} />
        Take photo
      </button>
      <button
        className="teacher-upload-chip"
        disabled={diagramBusy}
        onClick={() => openPicker('gallery', partIndex)}
        type="button"
      >
        <ImagePlus size={14} />
        {hasImage ? 'Replace file' : 'Choose file'}
      </button>
      {usablePageAssets.length ? (
        <button
          className="teacher-upload-chip"
          disabled={diagramBusy}
          onClick={() => {
            setActivePartIndex(partIndex);
            setTrayOpen((open) => !open);
          }}
          type="button"
        >
          From paper
        </button>
      ) : null}
      {hasImage ? (
        <button
          className="teacher-upload-chip teacher-upload-chip--danger"
          disabled={diagramBusy}
          onClick={() => void removeDiagram(partIndex)}
          type="button"
        >
          <Trash2 size={14} />
          Remove
        </button>
      ) : null}
    </div>
  );

  const renderPageAssetsTray = () => {
    if (!trayOpen || !usablePageAssets.length) return null;
    return (
      <div className="ws-page-assets-tray">
        <p className="ws-page-assets-tray__label">Attach a figure from this paper</p>
        <div className="ws-page-assets-tray__grid">
          {usablePageAssets.map((asset) => (
            <button
              className="ws-page-assets-tray__item"
              disabled={diagramBusy}
              key={asset.id}
              onClick={() => void attachFromAsset(asset.id, activePartIndex)}
              type="button"
            >
              <AuthBlobImage
                alt={asset.figLabel || asset.caption || 'Paper figure'}
                src={asset.imageUrl!}
              />
              <span>
                {formatPageAssetCaption(asset, {
                  pagePrefix: 'Page ',
                  reviewLabel: 'review',
                })}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  };

  const displayNumberLabel = content.meta.originalQuestionNumber
    ? String(content.meta.originalQuestionNumber)
    : String(number);
  const bodyStartsWithNumber = new RegExp(
    `^${displayNumberLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[.)]\\s*`,
    'i',
  ).test(displayBody);

  // Internal choice ("OR"): render branches with a divider instead of the raw
  // combined body. Editing still targets the combined body text; branches are
  // re-derived only at extract time (AI Edit modal is unchanged by design).
  const orBranches =
    content.meta.orBranches?.length === 2 ? content.meta.orBranches : undefined;

  const passage = content.meta.passage?.trim() ?? '';
  const hideAssertionReasonPassage =
    Boolean(passage) &&
    (isAssertionReasonBody(content.body) || isAssertionReasonBody(passage)) &&
    /ASSERTION[\s\-]*REASON\s+BASED|Both Assertion|Statement\s*[–\-]?\s*1\s+is\s+true|correct\s+explanation/i.test(
      passage,
    );

  const runCorrectPrint = async () => {
    if (!isPersistedQuestionId(item.id) || correcting) return;
    setCorrecting(true);
    setCorrectError(null);
    try {
      const data = await aiEditWorksheetQuestion(classId, worksheetId, item.id, {
        instruction: CORRECT_PRINT_INSTRUCTION,
      });
      onAiAccept({
        ...content,
        body: data.suggested.body,
        options: data.suggested.options ?? content.options,
        correctOption: data.suggested.correctOption ?? content.correctOption,
        answer: data.suggested.answer ?? content.answer,
        solutionSteps: data.suggested.solutionSteps ?? content.solutionSteps,
        marks: data.suggested.marks ?? content.marks,
      });
    } catch (error: unknown) {
      setCorrectError(formatAiEditError(error));
    } finally {
      setCorrecting(false);
    }
  };

  return (
    <>
      <article className="ws-question-card">
        {showPassage && passage && !hideAssertionReasonPassage ? (
          <div className="ws-question-card__passage">
            <MathText text={passage} />
          </div>
        ) : null}
        <div className="ws-question-card__head">
          <div className="ws-question-card__body">
            {bodyStartsWithNumber ? null : `${displayNumberLabel}. `}
            {isEditing ? (
              <textarea
                rows={3}
                value={content.body}
                onChange={(event) => onChange({ body: event.target.value })}
              />
            ) : content.body ? (
              <div className="ws-question-card__prompt">
                {orBranches ? (
                  <span className="ws-or-choice">
                    <span className="ws-or-choice__branch">
                      <MathText text={orBranches[0].text} />
                    </span>
                    <span aria-label="or" className="ws-or-choice__divider">
                      <span>OR</span>
                    </span>
                    <span className="ws-or-choice__branch">
                      <MathText text={orBranches[1].text} />
                    </span>
                  </span>
                ) : (
                  <MathText text={displayBody} />
                )}
              </div>
            ) : null}
            <label className="ws-question-card__marks" title="Marks for this question">
              <span className="ws-question-card__marks-bracket">[</span>
              <input
                aria-label={`Marks for question ${number}`}
                className="ws-question-card__marks-input"
                disabled={!canMutate}
                inputMode="decimal"
                min={0}
                onBlur={() => {
                  const next = commitMarksInput(marksDraft, item.marks);
                  setMarksDraft(String(next));
                  setMarksFocused(false);
                  if (next !== item.marks) onChange({ marks: next });
                  onMarksCommit?.(next);
                }}
                onChange={(event) => {
                  const raw = event.target.value;
                  setMarksDraft(raw);
                  const parsed = parseMarksInput(raw);
                  if (parsed != null) onChange({ marks: parsed });
                }}
                onFocus={() => {
                  setMarksFocused(true);
                  setMarksDraft(String(item.marks));
                }}
                step={0.5}
                type="text"
                value={marksFocused ? marksDraft : String(item.marks)}
              />
              <span className="ws-question-card__marks-bracket">]</span>
            </label>
          </div>
          {globalEditing ? (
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
            {content.meta.diagrams.map((diagram, index) => {
              const imageUrl = diagram.diagramImageUrl || diagramImageUrls[index];
              return (
                <div className="ws-diagrams__item" key={`${diagram.label ?? 'd'}-${index}`}>
                  {diagram.label ? (
                    <p className="ws-diagrams__label">{diagram.label}</p>
                  ) : null}
                  {imageUrl ? (
                    <AuthBlobImage
                      alt={diagram.label ? `Diagram ${diagram.label}` : 'Question diagram'}
                      className="ws-diagram ws-diagram--image"
                      src={imageUrl}
                    />
                  ) : diagram.diagramSvg ? (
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
                    <p className="ws-diagram-attach__hint">No photo attached yet.</p>
                  )}
                  {renderAttachChips(index, Boolean(imageUrl))}
                </div>
              );
            })}
          </div>
        ) : hasSingleDiagramImage ? (
          <div className="ws-diagrams">
            <div className="ws-diagrams__item">
              <AuthBlobImage
                alt="Question diagram"
                className="ws-diagram ws-diagram--image"
                src={diagramImageUrls[0]}
              />
              {renderAttachChips(undefined, true)}
            </div>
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
        ) : null}

        {!hasDiagramParts && !hasSingleDiagramImage && !hasFigureUrl ? (
          <div className="ws-diagram-attach">
            {renderAttachChips(undefined, false)}
            {renderPageAssetsTray()}
            {diagramBusy ? <p className="ws-diagram-attach__status">Uploading…</p> : null}
            {diagramError ? <p className="ws-diagram-attach__error">{diagramError}</p> : null}
          </div>
        ) : (
          <div className="ws-diagram-attach">
            {renderPageAssetsTray()}
            {diagramBusy ? <p className="ws-diagram-attach__status">Uploading…</p> : null}
            {diagramError ? <p className="ws-diagram-attach__error">{diagramError}</p> : null}
          </div>
        )}

        <input
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void uploadDiagram(file, activePartIndex);
          }}
          ref={galleryInputRef}
          type="file"
        />
        <input
          accept="image/*"
          capture="environment"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void uploadDiagram(file, activePartIndex);
          }}
          ref={cameraInputRef}
          type="file"
        />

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
          <div className="ws-question-card__actions">
            {canMutate && !isEditing && onStartEdit ? (
              <button
                className="teacher-upload-chip"
                onClick={onStartEdit}
                type="button"
              >
                <Pencil size={14} aria-hidden />
                Edit
              </button>
            ) : null}
            {canMutate && isEditing && !globalEditing ? (
              <>
                <button
                  className="ws-btn ws-btn--primary"
                  disabled={saving}
                  onClick={onSaveEdit}
                  type="button"
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button
                  className="ws-btn"
                  disabled={saving}
                  onClick={onCancelEdit}
                  type="button"
                >
                  Cancel
                </button>
              </>
            ) : null}
            <button className="ws-ai-edit-btn" onClick={() => setAiOpen(true)} type="button">
              <span aria-hidden>✦</span> AI Edit
            </button>
            <button
              className="ws-ai-edit-btn"
              disabled={correcting || saving || !isPersistedQuestionId(item.id)}
              onClick={() => void runCorrectPrint()}
              type="button"
            >
              {correcting ? 'Correcting…' : 'Correct Print'}
            </button>
            {canMutate && onRemove ? (
              <button
                aria-label={`Remove question ${number}`}
                className="teacher-upload-chip teacher-upload-chip--danger"
                disabled={saving}
                onClick={() => {
                  if (
                    window.confirm(
                      `Remove question ${number}? It will not be published or graded.`,
                    )
                  ) {
                    onRemove();
                  }
                }}
                type="button"
              >
                <Trash2 size={14} aria-hidden />
                Remove
              </button>
            ) : null}
          </div>
          <span className="ws-question-card__meta-type">
            {(displayOptions && displayOptions.length >= 2
              ? 'mcq'
              : content.questionType
            ).replace(/_/g, ' ')}{' '}
            · {item.source}
          </span>
          {correctError ? <p className="ws-diagram-attach__error">{correctError}</p> : null}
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
