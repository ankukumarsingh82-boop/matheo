/* UploadProblemModal — student picks/takes/drops/pastes a problem photo or PDF;
 * backend OCR extracts the math text and sends it through the normal solver.
 */
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { UploadAnalysisResult } from '../../lib/queries';
import { createManualWrongNote } from '../../lib/mutations';
import { ocrSolveMathHelperStream, queueOfflineOcrSolveMathHelper, type MathHelperOcrSolveItem } from '../../lib/mathHelper';
import MathText from '../MathText';
import { toast } from '../Toast';
import { Glyph } from '../onboarding/Glyph';
import { AiStageNotice } from '../AiStageNotice';
import { AppScaffold } from './AppScaffold';
import { OfflineMathHelperPanel } from './OfflineMathHelperPanel';
import { TabBar } from './TabBar';

type Props = { open: boolean; onClose: () => void };

type Tab = 'ai' | 'manual';
type Phase = 'pick' | 'analyzing' | 'result' | 'error';
type QueuedUpload = { file: File; previewUrl: string | null };
type CorrectorMode = 'modal' | 'page';

const MAX_UPLOAD_FILES = 10;

const uploadSolveStages = [
  'Reading uploaded image/PDF content',
  'Separating question-answer pairs',
  'Classifying class, chapter, topic, and concepts',
  'Retrieving NCERT curriculum context',
  'Retrieving or generating the marking scheme',
  'Loading student profile and personalization context',
  'Solving with the selected curriculum and rubric',
  'Verifying the answer and retrying if needed',
  'Checking descriptive-answer marks and formatting feedback',
  'Recording the learning signal',
];

const manualAddStages = [
  'Backend: reading the self-added question details',
  'AI classifier: identifying NCERT chapter and topic only',
  'Backend: creating the wrong-note record',
];

export function UploadProblemModal({ open, onClose }: Props) {
  if (!open) return null;
  return <UploadProblemExperience mode="modal" onClose={onClose} open={open} />;
}

export function UploadProblemScreen() {
  const navigate = useNavigate();

  return (
    <AppScaffold className="app-notes-screen" footer={<TabBar />}>
      <div className="stitch-page stitch-notes-page">
        <header className="stitch-page-header">
          <h1>Corrector</h1>
          <p>Upload a problem or answer sheet for review and get the AI feedback.</p>
        </header>

        <UploadProblemExperience mode="page" onClose={() => navigate('/app/notes')} open />
      </div>
    </AppScaffold>
  );
}

export function UploadProblemExperience({ mode, open, onClose }: Props & { mode: CorrectorMode }) {
  const [tab, setTab] = useState<Tab>('ai');
  const [phase, setPhase] = useState<Phase>('pick');
  const [uploads, setUploads] = useState<QueuedUpload[]>([]);
  const [manualUpload, setManualUpload] = useState<QueuedUpload | null>(null);
  const [manualQuestion, setManualQuestion] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadAnalysisResult | null>(null);
  const [streamedResults, setStreamedResults] = useState<MathHelperOcrSolveItem[]>([]);
  const [uploadExpectedCount, setUploadExpectedCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [studentAnswer, setStudentAnswer] = useState('');
  const [aiStage, setAiStage] = useState<string | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();

  const queueOffline = useMutation({
    mutationFn: (files: File[]) =>
      queueOfflineOcrSolveMathHelper({
        files,
        studentAnswer: studentAnswer.trim() || undefined,
      }),
    onSuccess: () => {
      invalidateOfflineRequests();
      clearFiles();
      setPhase('pick');
      toast('Offline corrector request saved. You can close the app and open the answer later.', 'success');
      if (mode === 'modal') onClose();
    },
    onError: (mutationError: unknown) => {
      setError(extractErrorMessage(mutationError) ?? 'Could not save the offline OCR request.');
      setPhase('error');
    },
  });

  const addFiles = (selected: File[]) => {
    const accepted = selected.filter(isAcceptedUpload);
    if (!accepted.length) return;
    setError(null);
    setResult(null);
    setStreamedResults([]);
    setUploadExpectedCount(null);
    setAiStage(null);
    setUploads((current) => {
      const seen = new Set(current.map((item) => fileKey(item.file)));
      const next = [...current];
      for (const file of accepted) {
        const key = fileKey(file);
        if (!seen.has(key) && next.length < MAX_UPLOAD_FILES) {
          seen.add(key);
          next.push({ file, previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null });
        }
      }
      return next;
    });
  };

  const addManualFile = (selected: File[]) => {
    const file = selected.find((item) => item.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(item.name));
    if (!file) return;
    if (manualUpload?.previewUrl) URL.revokeObjectURL(manualUpload.previewUrl);
    setManualError(null);
    setAiStage(null);
    setManualUpload({ file, previewUrl: URL.createObjectURL(file) });
  };

  const removeFile = (index: number) => {
    setResult(null);
    setStreamedResults([]);
    setUploadExpectedCount(null);
    setAiStage(null);
    setUploads((current) => {
      current[index]?.previewUrl && URL.revokeObjectURL(current[index].previewUrl!);
      return current.filter((_, i) => i !== index);
    });
  };

  const clearFiles = () => {
    uploads.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
    setUploads([]);
    setResult(null);
    setStreamedResults([]);
    setUploadExpectedCount(null);
    setAiStage(null);
  };

  const clearManualFile = () => {
    if (manualUpload?.previewUrl) URL.revokeObjectURL(manualUpload.previewUrl);
    setManualUpload(null);
  };

  useEffect(() => {
    if (!open) {
      setPhase('pick');
      setTab('ai');
      setResult(null);
      setStreamedResults([]);
      setUploadExpectedCount(null);
      setError(null);
      setManualError(null);
      setManualBusy(false);
      setManualQuestion('');
      setStudentAnswer('');
      setAiStage(null);
      setOfflineMode(false);
      clearFiles();
      clearManualFile();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const onPaste = (e: ClipboardEvent) => {
      const pasted = Array.from(e.clipboardData?.files ?? []).filter((item) => item.type.startsWith('image/'));
      if (pasted.length) {
        if (tab === 'manual') addManualFile(pasted);
        else addFiles(pasted);
      }
    };
    document.addEventListener('paste', onPaste);
    if (mode === 'modal') document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('paste', onPaste);
      if (mode === 'modal') document.body.style.overflow = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, tab, manualUpload, mode]);

  if (!open) return null;

  function handleUploadStage(stage: string) {
    setAiStage(stage);
    const match = stage.match(/Solving\s+(\d+)\s+extracted question-answer pair/i);
    if (match) setUploadExpectedCount(Number(match[1]));
  }

  function invalidateWrongNotes() {
    qc.invalidateQueries({ queryKey: ['wn-list'] });
    qc.invalidateQueries({ queryKey: ['wn-stats'] });
    qc.invalidateQueries({ queryKey: ['wn-recent'] });
  }

  function invalidateOfflineRequests() {
    qc.invalidateQueries({ queryKey: ['math-helper-offline-requests'] });
  }

  const analyze = async () => {
    if (!uploads.length) return;
    if (offlineMode) {
      setError(null);
      setAiStage(null);
      await queueOffline.mutateAsync(uploads.map((item) => item.file));
      return;
    }
    setPhase('analyzing');
    setError(null);
    setAiStage(null);
    setStreamedResults([]);
    setUploadExpectedCount(null);
    try {
      const r = await ocrSolveMathHelperStream({
        files: uploads.map((item) => item.file),
        studentAnswer: studentAnswer.trim() || undefined,
      }, handleUploadStage, (item) => {
        setStreamedResults((current) => appendUniqueUploadItem(current, item));
        if (item.savedWrongNote) invalidateWrongNotes();
      });
      setResult(r);
      setStreamedResults((current) => getUploadResultItems(r).reduce((items, item) => appendUniqueUploadItem(items, item), current));
      if (r.savedWrongNote) {
        invalidateWrongNotes();
      }
      setAiStage(null);
      setUploadExpectedCount(null);
      setPhase('result');
    } catch (e) {
      const msg = extractErrorMessage(e) ?? 'Upload failed';
      setError(msg);
      setAiStage(null);
      setUploadExpectedCount(null);
      setPhase('error');
    }
  };

  const retry = () => {
    setPhase('pick');
    setError(null);
    setResult(null);
    setStreamedResults([]);
    setUploadExpectedCount(null);
  };

  const selectTab = (nextTab: Tab) => {
    setTab(nextTab);
    setPhase('pick');
    setResult(null);
    setStreamedResults([]);
    setUploadExpectedCount(null);
    setError(null);
    setManualError(null);
    setAiStage(null);
  };

  const addManual = async () => {
    const question = manualQuestion.trim();
    if ((!manualUpload && !question) || manualBusy) return;
    setManualBusy(true);
    setManualError(null);
    setResult(null);
    setPhase('pick');
    setAiStage('AI classifier: identifying NCERT chapter and topic only');
    try {
      await createManualWrongNote({ errorType: 'OTHER', question, image: manualUpload?.file ?? null });
      qc.invalidateQueries({ queryKey: ['wn-list'] });
      qc.invalidateQueries({ queryKey: ['wn-stats'] });
      qc.invalidateQueries({ queryKey: ['wn-recent'] });
      onClose();
    } catch (e) {
      setManualError(extractErrorMessage(e) ?? 'Could not add question');
    } finally {
      setAiStage(null);
      setManualBusy(false);
    }
  };

  const content = (
    <div
      style={{
        width: mode === 'page' ? 'min(100%, 1120px)' : 540,
        maxWidth: '100%',
        maxHeight: mode === 'page' ? undefined : '90vh',
        overflow: mode === 'page' ? undefined : 'auto',
        background: 'var(--p-surface)',
        border: '1px solid var(--p-border)',
        borderRadius: 16,
        padding: mode === 'page' ? 24 : 22,
        color: 'var(--p-ink)',
        boxShadow: mode === 'page' ? 'var(--stitch-shadow)' : '0 20px 60px rgba(31,26,20,0.25)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 11, letterSpacing: '0.18em', color: 'var(--p-muted)', textTransform: 'uppercase', marginBottom: 4 }}>
            {mode === 'page' ? 'corrector' : 'Wrong notes'}
          </div>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 22, letterSpacing: '-0.01em' }}>
            Upload a problem
          </div>
        </div>
        {mode === 'modal' && (
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--p-ink-2)', fontSize: 22, lineHeight: 1, padding: 4 }}
          >×</button>
        )}
      </div>

      {phase === 'pick' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
          <button
            type="button"
            onClick={() => selectTab('ai')}
            style={tabButtonStyle(tab === 'ai')}
          >
            AI solve
            <span style={tabSubStyle(tab === 'ai')}>Step-check flow</span>
          </button>
          <button
            type="button"
            onClick={() => selectTab('manual')}
            style={tabButtonStyle(tab === 'manual')}
          >
            Question review
            <span style={tabSubStyle(tab === 'manual')}>Add a question for review</span>
          </button>
        </div>
      )}

      {phase === 'pick' && tab === 'ai' && (
        <PickPhase
          uploads={uploads}
          onAddFiles={addFiles}
          onRemoveFile={removeFile}
          onClearFiles={clearFiles}
          onAnalyze={analyze}
          studentAnswer={studentAnswer}
          onStudentAnswer={setStudentAnswer}
          offlineMode={offlineMode}
          onOfflineModeChange={setOfflineMode}
          busy={queueOffline.isPending}
          fileInputRef={fileInputRef}
        />
      )}

      {phase === 'pick' && tab === 'manual' && (
        <ManualPhase
          upload={manualUpload}
          question={manualQuestion}
          busy={manualBusy}
          error={manualError}
          aiStage={aiStage}
          onQuestionChange={setManualQuestion}
          onAddFiles={addManualFile}
          onClearFile={clearManualFile}
          onAdd={addManual}
        />
      )}

      {phase === 'analyzing' && (
        <AnalyzingPhase
          aiStage={aiStage}
          expectedCount={uploadExpectedCount}
          fileName={uploadSummary(uploads)}
          results={streamedResults}
        />
      )}

      {phase === 'result' && result && (
        <ResultPhase
          result={result}
          onRetry={retry}
          onClose={onClose}
        />
      )}

      {phase === 'error' && (
        <ErrorPhase error={error ?? 'Unknown error'} onRetry={retry} onClose={onClose} />
      )}

      <div style={{ marginTop: 16 }}>
        <OfflineMathHelperPanel />
      </div>
    </div>
  );

  if (mode === 'page') {
    return <div style={{ display: 'flex', justifyContent: 'center' }}>{content}</div>;
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        backgroundColor: 'rgba(31,26,20,0.55)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16,
      }}
    >
      <div onClick={(e) => e.stopPropagation()}>{content}</div>
    </div>
  );
}

function extractErrorMessage(e: unknown): string | null {
  const data = (e as { response?: { data?: any } })?.response?.data;
  const message = data?.error?.message ?? data?.message ?? (e as Error)?.message;
  if (Array.isArray(message)) return message.join('; ');
  return typeof message === 'string' ? message : null;
}

function PickPhase({
  uploads, onAddFiles, onRemoveFile, onClearFiles, onAnalyze, studentAnswer, onStudentAnswer, offlineMode, onOfflineModeChange, busy, fileInputRef,
}: {
  uploads: QueuedUpload[];
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
  onClearFiles: () => void;
  onAnalyze: () => void;
  studentAnswer: string;
  onStudentAnswer: (value: string) => void;
  offlineMode: boolean;
  onOfflineModeChange: (value: boolean) => void;
  busy: boolean;
  fileInputRef: React.RefObject<HTMLInputElement>;
}) {
  const hasUploads = uploads.length > 0;
  return (
    <div>
      <p style={{ fontSize: 13, color: 'var(--p-ink-2)', margin: '0 0 14px' }}>
        Add up to {MAX_UPLOAD_FILES} photos/PDFs. If your file picker only allows one, tap Add more again. AI will separate question and solution by content, even when the pages are mixed.
      </p>

      {/* Preview area */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onAddFiles(Array.from(e.dataTransfer.files ?? []));
        }}
        style={{
          border: '1.5px dashed var(--p-border)', borderRadius: 12,
          padding: 14, textAlign: 'center', background: 'var(--p-bg)', minHeight: 120,
          display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'stretch', justifyContent: 'center',
        }}
      >
        {hasUploads ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span className="eyebrow">{uploads.length}/{MAX_UPLOAD_FILES} files queued</span>
              <button
                type="button"
                onClick={onClearFiles}
                style={{ background: 'transparent', border: 'none', color: 'var(--p-primary)', cursor: 'pointer', fontSize: 12 }}
              >Clear all</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {uploads.map((item, index) => (
                <div key={fileKey(item.file)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 9, borderRadius: 10, background: 'var(--p-surface)', border: '1px solid var(--p-border)', textAlign: 'left' }}>
                  {item.previewUrl ? (
                    <img src={item.previewUrl} alt={item.file.name} style={{ width: 42, height: 42, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} />
                  ) : (
                    <div style={{ width: 42, height: 42, borderRadius: 8, background: 'var(--p-surface-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: 'var(--p-muted)', flexShrink: 0 }}>PDF</div>
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{index + 1}. {item.file.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--p-muted)', marginTop: 2 }}>{(item.file.size / 1024).toFixed(1)} KB</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveFile(index)}
                    style={{ background: 'transparent', border: 'none', color: 'var(--p-primary)', cursor: 'pointer', fontSize: 12 }}
                  >Remove</button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ color: 'var(--p-muted)', fontSize: 13 }}>
            Drop files, paste screenshots, take photos, or choose files below.
          </div>
        )}
      </div>

      <label style={{ ...fieldLabel, marginTop: 12 }}>Your answer optional
        <input
          value={studentAnswer}
          onChange={(e) => onStudentAnswer(e.target.value)}
          style={inputStyle}
          placeholder="e.g. x = 4"
        />
      </label>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 12.5, color: 'var(--p-ink-2)', cursor: 'pointer' }}>
        <input
          checked={offlineMode}
          disabled={busy}
          onChange={(e) => onOfflineModeChange(e.target.checked)}
          type="checkbox"
        />
        <span>Offline mode: keep processing after I close the app</span>
      </label>

      {/* Two-button picker — capture forces the camera on mobile, the other
          opens gallery / Files / Finder. capture is ignored on desktop. */}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button
          type="button"
          onClick={() => document.getElementById('upload-problem-camera')?.click()}
          style={{
            flex: 1, padding: '11px 12px', borderRadius: 10, fontSize: 13, fontWeight: 600,
            background: 'var(--p-primary)', color: 'var(--p-primary-fg)', border: 'none', cursor: 'pointer',
          }}
        >
          Take photo
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          style={{
            flex: 1, padding: '11px 12px', borderRadius: 10, fontSize: 13, fontWeight: 600,
            background: 'var(--p-surface)', color: 'var(--p-ink)', border: '1px solid var(--p-border)', cursor: 'pointer',
          }}
        >
          {hasUploads ? 'Add more' : 'Choose files'}
        </button>
      </div>

      <input
        id="upload-problem-camera"
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => {
          onAddFiles(Array.from(e.target.files ?? []));
          e.currentTarget.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        id="upload-problem-file"
        type="file"
        multiple
        accept="image/*,application/pdf"
        style={{ display: 'none' }}
        onChange={(e) => {
          onAddFiles(Array.from(e.target.files ?? []));
          e.currentTarget.value = '';
        }}
      />

      <div style={{ display: 'flex', gap: 8, marginTop: 14, justifyContent: 'flex-end' }}>
        {hasUploads && (
          <button
            onClick={onClearFiles}
            style={{
              background: 'transparent', border: '1px solid var(--p-border)', color: 'var(--p-ink-2)',
              padding: '9px 14px', borderRadius: 10, cursor: 'pointer', fontSize: 13,
            }}
          >Clear</button>
        )}
        <button
          onClick={onAnalyze}
          disabled={!hasUploads || busy}
          style={{
            background: hasUploads && !busy ? 'var(--p-primary)' : 'var(--p-border)',
            color: hasUploads && !busy ? 'var(--p-primary-fg)' : 'var(--p-muted)',
            border: 'none', padding: '10px 18px', borderRadius: 10,
            cursor: hasUploads && !busy ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 600,
          }}
        >
          {busy ? 'Saving offline...' : offlineMode ? `Save offline${hasUploads ? ` (${uploads.length})` : ''}` : `Analyze${hasUploads ? ` (${uploads.length})` : ''}`}
        </button>
      </div>
    </div>
  );
}

function ManualPhase({
  upload, question, busy, error, aiStage, onQuestionChange, onAddFiles, onClearFile, onAdd,
}: {
  upload: QueuedUpload | null;
  question: string;
  busy: boolean;
  error: string | null;
  aiStage: string | null;
  onQuestionChange: (value: string) => void;
  onAddFiles: (files: File[]) => void;
  onClearFile: () => void;
  onAdd: () => void;
}) {
  const canAdd = !!upload || !!question.trim();
  return (
    <div>
      <p style={{ fontSize: 13, color: 'var(--p-ink-2)', margin: '0 0 14px', lineHeight: 1.5 }}>
        Add a question for review. Type it, or drop, paste, take, or upload a question photo. AI will classify the unit/chapter only; it will not solve or mark the answer.
      </p>

      <label style={{ ...fieldLabel, marginBottom: 12 }}>Question text optional
        <textarea
          value={question}
          onChange={(e) => onQuestionChange(e.target.value)}
          rows={4}
          style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5 }}
          placeholder="Type or paste the question here. You can also attach a photo below."
        />
      </label>

      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onAddFiles(Array.from(e.dataTransfer.files ?? []));
        }}
        style={{
          border: '1.5px dashed var(--p-border)', borderRadius: 12,
          padding: 14, textAlign: 'center', background: 'var(--p-bg)', minHeight: 190,
          display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'stretch', justifyContent: 'center',
        }}
      >
        {upload ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {upload.previewUrl && (
              <img src={upload.previewUrl} alt={upload.file.name} style={{ width: '100%', maxHeight: 260, objectFit: 'contain', borderRadius: 10, border: '1px solid var(--p-border)', background: 'var(--p-surface)' }} />
            )}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, textAlign: 'left' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{upload.file.name}</div>
                <div style={{ fontSize: 11, color: 'var(--p-muted)', marginTop: 2 }}>{(upload.file.size / 1024).toFixed(1)} KB</div>
              </div>
              <button type="button" onClick={onClearFile} style={{ background: 'transparent', border: 'none', color: 'var(--p-primary)', cursor: 'pointer', fontSize: 12 }}>Remove</button>
            </div>
          </div>
        ) : (
          <div style={{ color: 'var(--p-muted)', fontSize: 13, lineHeight: 1.5 }}>
            Drop a screenshot here, paste from clipboard, take a photo, or choose an image. Text-only is also fine.
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button
          type="button"
          onClick={() => document.getElementById('manual-note-camera')?.click()}
          style={{
            flex: 1, padding: '11px 12px', borderRadius: 10, fontSize: 13, fontWeight: 600,
            background: 'var(--p-primary)', color: 'var(--p-primary-fg)', border: 'none', cursor: 'pointer',
          }}
        >
          Take photo
        </button>
        <button
          type="button"
          onClick={() => document.getElementById('manual-note-file')?.click()}
          style={{
            flex: 1, padding: '11px 12px', borderRadius: 10, fontSize: 13, fontWeight: 600,
            background: 'var(--p-surface)', color: 'var(--p-ink)', border: '1px solid var(--p-border)', cursor: 'pointer',
          }}
        >
          {upload ? 'Replace image' : 'Choose image'}
        </button>
      </div>

      <input
        id="manual-note-camera"
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => {
          onAddFiles(Array.from(e.target.files ?? []));
          e.currentTarget.value = '';
        }}
      />
      <input
        id="manual-note-file"
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          onAddFiles(Array.from(e.target.files ?? []));
          e.currentTarget.value = '';
        }}
      />

      {error && (
        <div style={{ marginTop: 12, background: '#FDECEA', border: '1px solid #F8D7D6', color: '#811E1A', padding: 10, borderRadius: 10, fontSize: 12.5 }}>
          {error}
        </div>
      )}

      <AiStageNotice
        active={busy}
        stage={aiStage}
        stages={manualAddStages}
        title="Adding wrong note"
        compact
        style={{ marginTop: 12 }}
      />

      <div style={{ display: 'flex', gap: 8, marginTop: 14, justifyContent: 'flex-end' }}>
        {upload && (
          <button
            onClick={onClearFile}
            style={{
              background: 'transparent', border: '1px solid var(--p-border)', color: 'var(--p-ink-2)',
              padding: '9px 14px', borderRadius: 10, cursor: 'pointer', fontSize: 13,
            }}
          >Clear</button>
        )}
        <button
          onClick={onAdd}
          disabled={!canAdd || busy}
          style={{
            background: canAdd && !busy ? 'var(--p-primary)' : 'var(--p-border)',
            color: canAdd && !busy ? 'var(--p-primary-fg)' : 'var(--p-muted)',
            border: 'none', padding: '10px 18px', borderRadius: 10,
            cursor: canAdd && !busy ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 600,
          }}
        >
          {busy ? 'Adding…' : 'Add'}
        </button>
      </div>
    </div>
  );
}

function fileKey(file: File) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function isAcceptedUpload(file: File) {
  const name = file.name.toLowerCase();
  return file.type.startsWith('image/')
    || file.type === 'application/pdf'
    || /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(name);
}

function uploadSummary(uploads: QueuedUpload[]) {
  if (uploads.length === 0) return '';
  if (uploads.length === 1) return uploads[0].file.name;
  return `${uploads.length} files: ${uploads.slice(0, 2).map((item) => item.file.name).join(', ')}${uploads.length > 2 ? '…' : ''}`;
}

function AnalyzingPhase({
  aiStage,
  expectedCount,
  fileName,
  results,
}: {
  aiStage: string | null;
  expectedCount: number | null;
  fileName: string;
  results: MathHelperOcrSolveItem[];
}) {
  const pendingCount = Math.max((expectedCount ?? 0) - results.length, 0);
  return (
    <div style={{ padding: '34px 8px', textAlign: 'center' }}>
      <div style={{ fontSize: 14, fontWeight: 600 }}>{expectedCount && expectedCount > 1 ? `Analyzing ${expectedCount} problems` : 'Analyzing the problem'}</div>
      <div style={{ fontSize: 12, color: 'var(--p-muted)', marginTop: 4 }}>
        {fileName}
      </div>
      <AiStageNotice
        active
        stage={aiStage}
        stages={uploadSolveStages}
        title="AI is reading your upload"
        compact
        style={{ marginTop: 14, textAlign: 'left' }}
      />
      {(results.length > 0 || pendingCount > 0) && (
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'left' }}>
          {results.map((item, index) => (
            <ResultCard key={`${item.index ?? index}-${item.extracted?.question ?? item.result.answer}`} item={item} title={`Solved ${index + 1}`} />
          ))}
          {pendingCount > 0 && <PendingResultCard count={pendingCount} solved={results.length} />}
        </div>
      )}
    </div>
  );
}

function ResultPhase({
  result, onRetry, onClose,
}: {
  result: UploadAnalysisResult;
  onRetry: () => void;
  onClose: () => void;
}) {
  const items = getUploadResultItems(result);
  return (
    <div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {items.map((item, index) => (
          <ResultCard
            key={`${item.index ?? index}-${item.extracted?.question ?? item.result.answer}`}
            item={item}
            result={result}
            title={items.length > 1 ? `Solution ${index + 1}` : undefined}
          />
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
        <button
          onClick={onRetry}
          style={{
            background: 'transparent', border: '1px solid var(--p-border)', color: 'var(--p-ink-2)',
            padding: '9px 14px', borderRadius: 10, cursor: 'pointer', fontSize: 13,
          }}
        >Try another</button>
        <button
          onClick={onClose}
          style={{
            background: 'var(--p-primary)', color: 'var(--p-primary-fg)', border: 'none',
            padding: '10px 18px', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600,
          }}
        >Done</button>
      </div>
    </div>
  );
}

function ResultCard({
  item,
  result,
  title,
}: {
  item: MathHelperOcrSolveItem;
  result?: UploadAnalysisResult;
  title?: string;
}) {
  const solve = item.result;
  const checked = solve.isStudentCorrect !== undefined && solve.isStudentCorrect !== null;
  const hasStudentWork = item.extracted?.hasStudentWork === true;
  const problemText = item.extracted?.question || result?.extractedText || '';
  return (
    <div style={{ border: '1px solid var(--p-border)', borderRadius: 12, padding: 12, background: 'var(--p-surface)' }}>
      {title && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--p-primary)', marginBottom: 8 }}>{title}</div>}

      {problemText && (
        <Section label="Problem">
          <MathText mode="llm-math" text={cleanMathText(problemText)} />
        </Section>
      )}

      {hasStudentWork && item.extracted?.studentWork && (
        <Section label="Student work">
          <MathText mode="llm-math" text={cleanMathText(item.extracted.studentWork)} />
        </Section>
      )}

      <Section label="Concept">
        <MathText text={[solve.detected.chapter, solve.detected.topic].filter(Boolean).join(' · ') || '—'} />
      </Section>

      <MarkingFeedback marking={solve.stepwiseMarking} />

      {!hasStudentWork && (solve.steps?.length || solve.explanation) && (
        <Section label="Reference solution">
          {solve.steps?.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {solve.steps.map((step, i) => (
                <div key={i} style={{ padding: 10, borderRadius: 10, background: 'var(--p-surface-2)', lineHeight: 1.55 }}>
                  <MathText mode="llm-math" text={cleanMathText(step)} />
                </div>
              ))}
            </div>
          ) : <MathText mode="llm-math" text={cleanMathText(solve.explanation)} />}
        </Section>
      )}

      <div style={{
        background: 'var(--p-primary-tint)', border: '1px solid var(--p-primary)',
        borderRadius: 10, padding: '10px 14px', marginTop: 12,
      }}>
        <div style={{ fontSize: 10.5, letterSpacing: '0.18em', color: 'var(--p-primary)', textTransform: 'uppercase' }}>
          Answer
        </div>
        <div style={{ marginTop: 4, fontSize: 15 }}>
          <MathText mode="llm-math" text={cleanMathText(solve.answer || '—')} />
        </div>
      </div>

      {(checked || item.message || result?.message) && <AnalysisBanner item={item} result={result} />}
    </div>
  );
}

function PendingResultCard({ count, solved }: { count: number; solved: number }) {
  return (
    <div style={{ border: '1px dashed var(--p-border)', borderRadius: 12, padding: 12, background: 'var(--p-bg)', color: 'var(--p-ink-2)' }}>
      <div style={{ fontSize: 13, fontWeight: 700 }}>{count === 1 ? 'Another solution is coming' : `${count} more solutions are coming`}</div>
      <div style={{ fontSize: 12, marginTop: 4 }}>{`Solved ${solved} so far.`}</div>
    </div>
  );
}

function getUploadResultItems(result: UploadAnalysisResult): MathHelperOcrSolveItem[] {
  return result.items?.length
    ? result.items
    : [{ index: 0, extracted: result.extracted, result: result.result, savedWrongNote: result.savedWrongNote, message: result.message }];
}

function appendUniqueUploadItem(items: MathHelperOcrSolveItem[], item: MathHelperOcrSolveItem) {
  const hasSameItem = items.some((existing) => {
    if (existing.index !== undefined && item.index !== undefined) return existing.index === item.index;
    return existing.extracted?.question === item.extracted?.question && existing.result.answer === item.result.answer;
  });
  return hasSameItem ? items : [...items, item];
}

function cleanMathText(text: string) {
  return text.replace(/\\\\([()[\]])/g, '\\$1');
}

function MarkingFeedback({ marking }: { marking: UploadAnalysisResult['result']['stepwiseMarking'] }) {
  if (!marking) return null;
  const missing = marking.missingSteps ?? [];
  const satisfied = marking.satisfiedSteps ?? [];
  const allPresent = isAllPresent(marking);
  return (
    <Section label="Descriptive answer check">
      <div style={{ padding: 12, borderRadius: 10, background: allPresent ? '#E8F5E9' : '#FFF8E1', border: '1px solid #EAD8A4', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 13, lineHeight: 1.55 }}>
          <strong>{marking.awardedMarks ?? 0}/{marking.totalMarks ?? 0} marks</strong>{' '}
          <MathText mode="llm-math" text={cleanMathText(allPresent ? 'All required steps are present for full marks.' : (marking.overallFeedback ?? ''))} />
        </div>
        {missing.length > 0 && <FeedbackList title="Steps to add" items={missing} />}
        {!allPresent && satisfied.length > 0 && <FeedbackList title="Steps present" items={satisfied} />}
        {marking.improvementFocus && <div style={{ fontSize: 12.5, color: '#9A6A00' }}><MathText mode="llm-math" text={cleanMathText(marking.improvementFocus)} /></div>}
      </div>
    </Section>
  );
}

function AnalysisBanner({ item, result }: { item: MathHelperOcrSolveItem; result?: UploadAnalysisResult }) {
  const solve = item.result;
  const marking = solve.stepwiseMarking;
  const allPresent = isAllPresent(marking);
  const batchMessage = result?.items?.length ? undefined : result?.message;
  const batchSavedWrongNote = result?.items?.length ? false : result?.savedWrongNote;
  const needsReview = item.savedWrongNote || batchSavedWrongNote || solve.isStudentCorrect === false || hasLostMarks(marking);
  const text = item.message || batchMessage
    || (allPresent ? 'Well done. All required steps are present.' : solve.isStudentCorrect ? 'Your answer looks correct.' : 'Your answer needs review.');
  return (
    <div style={{ marginTop: 12, padding: 10, background: allPresent ? '#E8F5E9' : needsReview ? '#FFF8E1' : '#E8F5E9', border: '1px solid #EAD8A4', borderRadius: 8, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8 }}>
      <Glyph.Check accent={allPresent || !needsReview ? '#2E7D32' : '#9A6A00'} size={14} />
      <span>{text}</span>
    </div>
  );
}

function isAllPresent(marking: UploadAnalysisResult['result']['stepwiseMarking'] | undefined | null) {
  if (!marking) return false;
  const missing = marking.missingSteps ?? [];
  const hasStepResults = (marking.stepResults?.length ?? 0) > 0;
  return marking.isComplete === true || (
    hasStepResults
    && missing.length === 0
    && marking.hasConceptualError !== true
    && marking.finalAnswerCorrect !== false
    && typeof marking.totalMarks === 'number'
    && marking.awardedMarks === marking.totalMarks
  );
}

function hasLostMarks(marking: UploadAnalysisResult['result']['stepwiseMarking'] | undefined | null) {
  return typeof marking?.totalMarks === 'number' && typeof marking.awardedMarks === 'number' && marking.awardedMarks < marking.totalMarks;
}

function FeedbackList({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#5C6B85', marginBottom: 5 }}>{title}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        {items.map((item, i) => <div key={i} style={{ fontSize: 12.5, lineHeight: 1.5 }}><MathText mode="llm-math" text={cleanMathText(item)} /></div>)}
      </div>
    </div>
  );
}

const fieldLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 10.5, color: 'var(--p-muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 11px', borderRadius: 8, border: '1px solid var(--p-border)', background: 'var(--p-surface)', color: 'var(--p-ink)', font: 'inherit', fontSize: 12.5 };

function tabButtonStyle(active: boolean): React.CSSProperties {
  return {
    border: `1px solid ${active ? 'var(--p-primary)' : 'var(--p-border)'}`,
    background: active ? 'var(--p-primary-tint)' : 'var(--p-surface)',
    color: active ? 'var(--p-primary)' : 'var(--p-ink)',
    borderRadius: 12,
    padding: '10px 12px',
    textAlign: 'left',
    cursor: 'pointer',
    fontSize: 13,
    fontWeight: 700,
    display: 'flex',
    flexDirection: 'column',
    gap: 3,
  };
}

function tabSubStyle(active: boolean): React.CSSProperties {
  return {
    fontSize: 11,
    fontWeight: 500,
    color: active ? 'var(--p-primary)' : 'var(--p-muted)',
  };
}

function ErrorPhase({ error, onRetry, onClose }: { error: string; onRetry: () => void; onClose: () => void }) {
  return (
    <div>
      <div style={{
        background: '#FDECEA', border: '1px solid #F8D7D6', color: '#811E1A',
        padding: 12, borderRadius: 10, fontSize: 13,
      }}>
        {error}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14, justifyContent: 'flex-end' }}>
        <button
          onClick={onClose}
          style={{
            background: 'transparent', border: '1px solid var(--p-border)', color: 'var(--p-ink-2)',
            padding: '9px 14px', borderRadius: 10, cursor: 'pointer', fontSize: 13,
          }}
        >Close</button>
        <button
          onClick={onRetry}
          style={{
            background: 'var(--p-primary)', color: 'var(--p-primary-fg)', border: 'none',
            padding: '10px 18px', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600,
          }}
        >Try again</button>
      </div>
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontSize: 10.5, letterSpacing: '0.18em', color: 'var(--p-muted)', textTransform: 'uppercase', marginBottom: 4 }}>
        {label}
      </div>
      <div style={{ fontSize: 13.5, color: 'var(--p-ink)' }}>{children}</div>
    </div>
  );
}
