import { useEffect, useRef, useState, type RefObject } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Camera,
  ChevronDown,
  FileUp,
  Lightbulb,
  PenSquare,
  X,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { AiStageNotice } from '../AiStageNotice';
import {
  queueOfflineOcrSolveMathHelper,
  queueOfflineSolveMathHelper,
  ocrSolveMathHelperStream,
  solveMathHelperStream,
  type MathHelperOcrSolveItem,
  type MathHelperSolveResponse,
} from '../../lib/mathHelper';
import MathText from '../MathText';
import { toast } from '../Toast';
import { AppScaffold } from './AppScaffold';
import { ConsentPromptCard } from './ConsentPromptCard';
import { OfflineMathHelperPanel } from './OfflineMathHelperPanel';
import { TabBar } from './TabBar';
import { TutorChatPanel } from './tutor/TutorChatPanel';

const classLevels = [7, 8, 9, 10, 11, 12];
const STORAGE_KEY = 'mathema.solve-session';

const typedSolveStages = [
  'LangGraph: classifying class, chapter, topic, and concepts',
  'LangGraph: retrieving NCERT curriculum context',
  'LangGraph: retrieving or generating the marking scheme',
  'LangGraph: loading student profile and personalization context',
  'LangGraph: solving with the selected curriculum and rubric',
  'LangGraph: verifying the answer and retrying if needed',
  'LangGraph: checking descriptive-answer marks and formatting feedback',
  'LangGraph: recording the learning signal',
];

const uploadSolveStages = [
  'OCR workflow: reading uploaded image/PDF content',
  'OCR workflow: separating question-answer pairs',
  ...typedSolveStages,
];

type QueuedFile = {
  file: File;
  previewUrl: string | null;
};

type SolveSessionState = {
  classLevel: number;
  question: string;
  studentAnswer: string;
  solveResults: MathHelperOcrSolveItem[];
  solveVersion: number;
  error: string | null;
  uploadExpectedCount: number | null;
};

function loadStoredSolveSession(): SolveSessionState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SolveSessionState> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.classLevel !== 'number') return null;
    if (typeof parsed.question !== 'string') return null;
    if (typeof parsed.studentAnswer !== 'string') return null;
    if (!Array.isArray(parsed.solveResults)) return null;
    if (typeof parsed.solveVersion !== 'number') return null;
    if (parsed.error !== null && typeof parsed.error !== 'string') return null;
    if (parsed.uploadExpectedCount !== null && typeof parsed.uploadExpectedCount !== 'number') return null;
    return {
      classLevel: parsed.classLevel,
      question: parsed.question,
      studentAnswer: parsed.studentAnswer,
      solveResults: parsed.solveResults,
      solveVersion: parsed.solveVersion,
      error: parsed.error,
      uploadExpectedCount: parsed.uploadExpectedCount,
    };
  } catch {
    return null;
  }
}

function extractErrorMessage(error: unknown) {
  const data = (error as { response?: { data?: any } })?.response?.data;
  const message = data?.error?.message ?? data?.message ?? (error as Error)?.message;
  if (Array.isArray(message)) return message.join('; ');
  return typeof message === 'string' ? message : null;
}

function buildSolveSteps(data: MathHelperSolveResponse) {
  const parts = [
    {
      title: 'Spot the chapter lens',
      body: data.detected.concepts.length
        ? `${data.detected.chapter} · ${data.detected.topic} · ${data.detected.concepts.join(', ')}`
        : `${data.detected.chapter} · ${data.detected.topic}`,
    },
    {
      title: 'Use the strongest hint',
      body: data.personalizedLearning ?? data.hints[0] ?? data.explanation,
    },
    {
      title: 'Check the common slip',
      body:
        data.mistakeDiagnosis ??
        data.hints[1] ??
        data.verification.caution ??
        'No major mistake pattern was detected on this one.',
    },
  ];

  return parts.filter(
    (step, index, array) => step.body && array.findIndex((item) => item.body === step.body) === index,
  );
}

export function MathHelperScreen({ embedded = false }: { embedded?: boolean }) {
  const storedSession = loadStoredSolveSession();
  const [classLevel, setClassLevel] = useState(storedSession?.classLevel ?? 12);
  const [question, setQuestion] = useState(storedSession?.question ?? '');
  const [studentAnswer, setStudentAnswer] = useState(storedSession?.studentAnswer ?? '');
  const [solveResults, setSolveResults] = useState<MathHelperOcrSolveItem[]>(storedSession?.solveResults ?? []);
  const [solveVersion, setSolveVersion] = useState(storedSession?.solveVersion ?? 0);
  const [error, setError] = useState<string | null>(storedSession?.error ?? null);
  const [aiStage, setAiStage] = useState<string | null>(null);
  const [uploadExpectedCount, setUploadExpectedCount] = useState<number | null>(storedSession?.uploadExpectedCount ?? null);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [offlineMode, setOfflineMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queuedFilesRef = useRef<QueuedFile[]>([]);
  const queryClient = useQueryClient();
  const resultPanelRef = useRef<HTMLElement>(null);

  const solve = useMutation({
    mutationFn: () =>
      solveMathHelperStream({
        classLevel,
        question,
        studentAnswer: studentAnswer.trim() || undefined,
      }, setAiStage),
    onSuccess: (data) => {
      setSolveResults([{ index: 0, result: data }]);
      if (data.savedWrongNote) invalidateWrongNotes(queryClient);
      setError(null);
      setAiStage(null);
    },
    onError: (mutationError: unknown) => {
      setError(extractErrorMessage(mutationError) ?? 'Solver is unavailable right now. Please try again in a moment.');
      setAiStage(null);
    },
  });

  const ocrSolve = useMutation({
    mutationFn: (files: File[]) =>
      ocrSolveMathHelperStream({
        files,
        classLevel,
        studentAnswer: studentAnswer.trim() || undefined,
      }, handleUploadStage, (item) => {
        setSolveResults((current) => appendUniqueSolveItem(current, item));
        if (item.savedWrongNote) invalidateWrongNotes(queryClient);
      }),
    onSuccess: (data) => {
      const extractedQuestion = data.extracted?.question?.trim();
      const extractedAnswer = data.extracted?.studentAnswer?.trim();
      setQuestion(extractedQuestion || data.extractedText);
      if (!studentAnswer.trim() && extractedAnswer) {
        setStudentAnswer(extractedAnswer);
      }
      setSolveResults((current) => {
        const finalItems = data.items ?? [{ index: 0, extracted: data.extracted, result: data.result, savedWrongNote: data.savedWrongNote, message: data.message }];
        return finalItems.reduce((items, item) => appendUniqueSolveItem(items, item), current);
      });
      if (data.savedWrongNote) invalidateWrongNotes(queryClient);
      setError(null);
      setAiStage(null);
      setUploadExpectedCount(null);
      clearQueuedFiles();
    },
    onError: (mutationError: unknown) => {
      setError(extractErrorMessage(mutationError) ?? 'OCR solve is unavailable right now. Please try again in a moment.');
      setAiStage(null);
      setUploadExpectedCount(null);
    },
  });

  const queueOfflineSolve = useMutation({
    mutationFn: () =>
      queueOfflineSolveMathHelper({
        classLevel,
        question,
        studentAnswer: studentAnswer.trim() || undefined,
      }),
    onSuccess: () => {
      prepareForNewSolve();
      invalidateOfflineRequests(queryClient);
      toast('Offline solve saved. You can close the app and open the answer later.', 'success');
    },
    onError: (mutationError: unknown) => {
      setError(extractErrorMessage(mutationError) ?? 'Could not save the offline solve request.');
    },
  });

  const queueOfflineOcrSolve = useMutation({
    mutationFn: (files: File[]) =>
      queueOfflineOcrSolveMathHelper({
        files,
        classLevel,
        studentAnswer: studentAnswer.trim() || undefined,
      }),
    onSuccess: () => {
      prepareForNewSolve({ clearQuestion: true });
      clearQueuedFiles();
      invalidateOfflineRequests(queryClient);
      toast('Offline corrector request saved. You can close the app and open the answer later.', 'success');
    },
    onError: (mutationError: unknown) => {
      setError(extractErrorMessage(mutationError) ?? 'Could not save the offline OCR request.');
    },
  });

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const pasted = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'));
      if (pasted.length) {
        queueFiles(pasted);
      }
    };

    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  useEffect(() => {
    queuedFilesRef.current = queuedFiles;
  }, [queuedFiles]);

  useEffect(
    () => () => {
      releaseQueuedFiles(queuedFilesRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!solveResults.length || !resultPanelRef.current) return;
    window.requestAnimationFrame(() => {
      resultPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [solveResults.length]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
      classLevel,
      question,
      studentAnswer,
      solveResults,
      solveVersion,
      error,
      uploadExpectedCount,
    } satisfies SolveSessionState));
  }, [classLevel, error, question, solveResults, solveVersion, studentAnswer, uploadExpectedCount]);

  function releaseQueuedFiles(items: QueuedFile[]) {
    items.forEach((item) => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    });
  }

  function prepareForNewSolve(options?: { clearQuestion?: boolean }) {
    setSolveResults([]);
    setError(null);
    setAiStage(null);
    setUploadExpectedCount(null);
    setSolveVersion((current) => current + 1);
    if (options?.clearQuestion) {
      setQuestion('');
    }
  }

  function queueFiles(files: File[]) {
    const accepted = files.filter((file) => file.type.startsWith('image/') || file.type === 'application/pdf');
    if (!accepted.length) return;

    prepareForNewSolve({ clearQuestion: true });
    releaseQueuedFiles(queuedFilesRef.current);
    const nextFiles = accepted.map((file) => ({
      file,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
    }));
    setQueuedFiles(nextFiles);
    if (offlineMode) {
      queueOfflineOcrSolve.mutate(accepted);
      return;
    }
    ocrSolve.mutate(accepted);
  }

  function clearQueuedFiles() {
    releaseQueuedFiles(queuedFilesRef.current);
    setQueuedFiles([]);
  }

  function removeQueuedFile(index: number) {
    setQueuedFiles((current) => {
      const next = [...current];
      const [removed] = next.splice(index, 1);
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
      return next;
    });
  }

  function handleUploadStage(stage: string, node?: string) {
    setAiStage(stage);
    const match = stage.match(/Solving\s+(\d+)\s+extracted question-answer pair/i);
    if (match) {
      setUploadExpectedCount(Number(match[1]));
    }
    if (node === 'extract_wrong_note_parts') {
      setUploadExpectedCount(null);
    }
  }

  const busy = solve.isPending || ocrSolve.isPending || queueOfflineSolve.isPending || queueOfflineOcrSolve.isPending;
  const solveResult = solveResults[0]?.result ?? null;
  const solvePointers = solveResult ? buildSolveSteps(solveResult) : [];
  const pendingUploadResults = Math.max((uploadExpectedCount ?? 0) - solveResults.length, 0);
  const expectedResultCount = uploadExpectedCount ?? solveResults.length;

  const page = (
      <div className="stitch-page stitch-solver-page">
        <header className="stitch-page-header">
          <h1>Solve</h1>
          <p>Paste a problem and get the next move.</p>
        </header>

        <ConsentPromptCard
          allowLabel="Share anonymized solver samples"
          description="If you opt in here, we can use de-identified solver interactions to improve future hints and worked examples."
          kind="AI_TRAINING"
          placement="solve"
          snoozeDays={7}
          title="Help improve AI tutoring"
        />

        <div className="stitch-solver-grid">
          <div className="stitch-solver-grid__main">
            <section
              className="stitch-surface-card stitch-solver-composer"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                queueFiles(Array.from(event.dataTransfer.files ?? []));
              }}
            >
              <div className="stitch-solver-composer__chips">
                <span className="stitch-pill">{`Class ${classLevel}`}</span>
                {queuedFiles.length ? <span className="stitch-pill">{`${queuedFiles.length} queued`}</span> : null}
              </div>

              <textarea
                className="stitch-solver-composer__textarea"
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Paste the problem here..."
                rows={6}
                value={question}
              />

              <label className="stitch-input-label" htmlFor="student-answer">
                Your answer
              </label>
              <div className="stitch-solver-composer__answer-row">
                <div className="stitch-select-wrap">
                  <select
                    className="stitch-select"
                    onChange={(event) => setClassLevel(Number(event.target.value))}
                    value={classLevel}
                  >
                    {classLevels.map((value) => (
                      <option key={value} value={value}>
                        {`Class ${value}`}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="stitch-select__icon" size={16} />
                </div>
                <input
                  className="stitch-input"
                  id="student-answer"
                  onChange={(event) => setStudentAnswer(event.target.value)}
                  placeholder="e.g., v = 4.5 m/s"
                  value={studentAnswer}
                />
              </div>

              <div className="stitch-solver-composer__actions">
                <button className="stitch-link-button" onClick={() => fileInputRef.current?.click()} type="button">
                  <Camera size={18} />
                  Use photo
                </button>
                <button
                  className="stitch-link-button stitch-link-button--muted"
                  onClick={() => fileInputRef.current?.click()}
                  type="button"
                >
                  <FileUp size={18} />
                  Upload PDF
                </button>
                <button
                  className="stitch-primary-button"
                  disabled={question.trim().length < 3 || busy}
                  onClick={() => {
                    prepareForNewSolve();
                    if (offlineMode) {
                      queueOfflineSolve.mutate();
                      return;
                    }
                    solve.mutate();
                  }}
                  type="button"
                >
                  {busy ? 'Working...' : offlineMode ? 'Save offline' : 'Solve'}
                  <ArrowRight size={16} />
                </button>
              </div>

              <label className="stitch-inline-note" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  checked={offlineMode}
                  disabled={busy}
                  onChange={(event) => setOfflineMode(event.target.checked)}
                  type="checkbox"
                />
                <span>Offline mode: keep processing after I close the app</span>
              </label>

              <AiStageNotice
                active={solve.isPending || ocrSolve.isPending}
                stage={aiStage}
                stages={ocrSolve.isPending ? uploadSolveStages : typedSolveStages}
                title={ocrSolve.isPending ? 'AI is reading your upload' : 'AI solver is thinking'}
              />

              <input
                accept="image/*,application/pdf"
                multiple
                onChange={(event) => queueFiles(Array.from(event.target.files ?? []))}
                ref={fileInputRef}
                style={{ display: 'none' }}
                type="file"
              />

              {queuedFiles.length ? (
                <div className="stitch-upload-queue">
                  <div className="stitch-upload-queue__head">
                    <div className="stitch-inline-note">
                      {ocrSolve.isPending
                        ? `Solving ${queuedFiles.length} upload${queuedFiles.length > 1 ? 's' : ''}...`
                        : `Solved from ${queuedFiles.length} upload${queuedFiles.length > 1 ? 's' : ''}.`}
                    </div>
                    <button
                      className="stitch-link-button stitch-link-button--muted"
                      disabled={busy}
                      onClick={clearQueuedFiles}
                      type="button"
                    >
                      Clear
                    </button>
                  </div>

                  <div className="stitch-upload-queue__grid">
                    {queuedFiles.map((item, index) => (
                      <div key={`${item.file.name}-${index}`} className="stitch-upload-queue__item">
                        <button
                          aria-label={`Remove ${item.file.name}`}
                          className="stitch-upload-queue__remove"
                          onClick={() => removeQueuedFile(index)}
                          type="button"
                        >
                          <X size={14} />
                        </button>
                        {item.previewUrl ? (
                          <img
                            alt="Queued problem preview"
                            className="stitch-upload-queue__preview"
                            src={item.previewUrl}
                          />
                        ) : (
                          <div className="stitch-upload-queue__preview stitch-upload-queue__preview--file">PDF</div>
                        )}
                        <div className="stitch-inline-note stitch-upload-queue__name">{item.file.name}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {error ? <div className="stitch-inline-error">{error}</div> : null}
            </section>

            {solveResults.length || (ocrSolve.isPending && uploadExpectedCount) ? (
              <div style={{ display: 'grid', gap: 16 }}>
                {solveResults.map((item, index) => (
                  <SolveResultPanel
                    key={`${item.index ?? index}-${item.extracted?.question ?? item.result.answer}`}
                    data={item.result}
                    extracted={item.extracted}
                    message={item.message}
                    panelRef={index === 0 ? resultPanelRef : undefined}
                    title={expectedResultCount > 1 ? `Solved upload ${index + 1}` : undefined}
                  />
                ))}
                {ocrSolve.isPending && (pendingUploadResults > 0 || !solveResults.length) ? (
                  <PendingSolvePanel count={pendingUploadResults} solved={solveResults.length} />
                ) : null}
              </div>
            ) : null}

          </div>

          <div className="stitch-solver-grid__side">
            <OfflineMathHelperPanel />

            {solveResult && solvePointers.length > 0 ? (
              <Card className="stitch-surface-card stitch-card-shell stitch-solver-path">
                <CardContent className="stitch-card-shell__content">
                  <div className="stitch-card-title">
                    <PenSquare size={18} />
                    <h2>Path</h2>
                  </div>
                  <div className="stitch-step-list">
                    {solvePointers.map((pointer, index) => (
                      <div key={`${pointer.title}-${index}`} className="stitch-step-card">
                        <div className="stitch-step-card__index">{index + 1}</div>
                        <div className="stitch-step-card__body">
                          <h3>{pointer.title}</h3>
                          <p>
                            <MathText mode="llm-math" text={cleanMathText(pointer.body)} />
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ) : null}

            {solveResult ? (
              <Card className="stitch-surface-card stitch-card-shell">
                <CardContent className="stitch-card-shell__content">
                  <div className="stitch-card-title">
                    <Lightbulb size={18} />
                    <h2>Next practice</h2>
                  </div>
                  <MiniList items={solveResult.nextPractice} />
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>

        <TutorChatPanel question={question} sessionKey={solveVersion} solveResult={solveResult} />
      </div>
  );

  if (embedded) return page;

  return (
    <AppScaffold className="stitch-shell--solver" footer={<TabBar />}>
      {page}
    </AppScaffold>
  );
}

function invalidateWrongNotes(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ['wn-list'] });
  queryClient.invalidateQueries({ queryKey: ['wn-stats'] });
  queryClient.invalidateQueries({ queryKey: ['wn-recent'] });
}

function invalidateOfflineRequests(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ['math-helper-offline-requests'] });
}

function appendUniqueSolveItem(items: MathHelperOcrSolveItem[], item: MathHelperOcrSolveItem) {
  const hasSameItem = items.some((existing) => {
    if (existing.index !== undefined && item.index !== undefined) return existing.index === item.index;
    return existing.extracted?.question === item.extracted?.question && existing.result.answer === item.result.answer;
  });
  return hasSameItem ? items : [...items, item];
}

function cleanMathText(text: string) {
  return text.replace(/\\\\([()[\]])/g, '\\$1');
}

function PendingSolvePanel({ count, solved }: { count: number; solved: number }) {
  return (
    <section className="stitch-surface-card stitch-solver-result" style={{ display: 'grid', gap: 10, opacity: 0.82 }}>
      <div className="stitch-card-title">
        <Lightbulb size={18} />
        <h2>{count === 1 ? 'Another answer is coming' : `${count} more answers are coming`}</h2>
      </div>
      <div className="stitch-inline-note">
        {`Solved ${solved} so far. Remaining question-answer pair${count > 1 ? 's are' : ' is'} still running.`}
      </div>
    </section>
  );
}

function SolveResultPanel({
  data,
  extracted,
  message,
  panelRef,
  title,
}: {
  data: MathHelperSolveResponse;
  extracted?: MathHelperOcrSolveItem['extracted'];
  message?: string;
  panelRef?: RefObject<HTMLElement>;
  title?: string;
}) {
  const checked = data.isStudentCorrect !== undefined && data.isStudentCorrect !== null;
  const allStudentStepsPresent = isCompleteStepwiseMarking(data.stepwiseMarking);

  return (
    <section ref={panelRef} className="stitch-surface-card stitch-solver-result" style={{ display: 'grid', gap: 16 }}>
      <div className="stitch-card-title">
        <Lightbulb size={18} />
        <h2>{title ?? 'Verified Answer'}</h2>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        <span className="stitch-inline-note">{`${data.detected.chapter} · ${data.detected.topic}`}</span>
        {extracted?.question ? (
          <div style={{ color: 'rgba(73, 88, 112, 0.94)', lineHeight: 1.6 }}>
            <MathText mode="llm-math" text={cleanMathText(extracted.question)} />
          </div>
        ) : null}
        <div style={{ color: 'var(--stitch-ink, #1a2436)', fontSize: 'clamp(1.35rem, 2vw, 1.8rem)', lineHeight: 1.25 }}>
          <MathText mode="llm-math" text={cleanMathText(data.answer)} />
        </div>
        {checked ? (
          <div className="stitch-inline-note">
            {data.isStudentCorrect ? 'Your answer matches the verified result.' : 'Your answer needs another pass.'}
          </div>
        ) : null}
        {message ? <Pill text={message} tone={message.toLowerCase().includes('saved') ? 'warn' : undefined} /> : null}
      </div>

      <MarkingFeedback marking={data.stepwiseMarking} />
      {!allStudentStepsPresent ? <StepList items={data.steps} /> : null}

      {!data.steps.length && data.explanation ? (
        <div style={{ color: 'rgba(73, 88, 112, 0.94)', lineHeight: 1.7 }}>
          <MathText mode="llm-math" text={cleanMathText(data.explanation)} />
        </div>
      ) : null}

      {data.personalizedLearning ? <Pill text={data.personalizedLearning} /> : null}
      {data.mistakeDiagnosis ? <Pill text={data.mistakeDiagnosis} tone="warn" /> : null}

      <MiniList items={data.hints} title="Hints" />

      <div className="stitch-inline-note">
        {`Verified via ${data.verification.method.toUpperCase()} · ${Math.round(data.verification.confidence * 100)}% confidence`}
      </div>
    </section>
  );
}

function MarkingFeedback({ marking }: { marking: MathHelperSolveResponse['stepwiseMarking'] }) {
  if (!marking) return null;

  const missing = marking.missingSteps ?? [];
  const satisfied = marking.satisfiedSteps ?? [];
  const allPresent = isCompleteStepwiseMarking(marking);

  return (
    <div
      style={{
        borderRadius: 18,
        border: '1px solid var(--stitch-line, rgba(26, 36, 54, 0.12))',
        padding: 16,
        background: allPresent ? 'rgba(226, 241, 230, 0.7)' : 'rgba(251, 242, 225, 0.78)',
        display: 'grid',
        gap: 12,
      }}
    >
      <span className="stitch-inline-note">Descriptive answer check</span>
      <div style={{ color: 'var(--stitch-ink, #1a2436)', lineHeight: 1.6 }}>
        <strong>{`${marking.awardedMarks ?? 0}/${marking.totalMarks ?? 0} marks`}</strong>{' '}
        <MathText
          mode="llm-math"
          text={cleanMathText(allPresent ? 'All required steps are present for full descriptive-answer marks.' : (marking.overallFeedback ?? ''))}
        />
      </div>
      {missing.length > 0 ? <MiniList items={missing} title="Steps to add" /> : null}
      {!allPresent && satisfied.length > 0 ? <MiniList items={satisfied} title="Steps present" /> : null}
      {marking.improvementFocus ? <Pill text={marking.improvementFocus} tone="warn" /> : null}
    </div>
  );
}

function isCompleteStepwiseMarking(marking: MathHelperSolveResponse['stepwiseMarking'] | undefined | null) {
  if (!marking) return false;

  const missing = marking.missingSteps ?? [];
  const hasStepResults = (marking.stepResults?.length ?? 0) > 0;

  return (
    marking.isComplete === true ||
    (hasStepResults &&
      missing.length === 0 &&
      marking.hasConceptualError !== true &&
      marking.finalAnswerCorrect !== false &&
      typeof marking.totalMarks === 'number' &&
      marking.awardedMarks === marking.totalMarks)
  );
}

function StepList({ items }: { items: string[] }) {
  if (!items?.length) return null;

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <span className="stitch-inline-note">Step-by-step solution</span>
      {items.map((item, index) => (
        <div
          key={`${item}-${index}`}
          style={{
            padding: 14,
            borderRadius: 16,
            background: 'rgba(244, 247, 251, 0.92)',
            color: 'var(--stitch-ink, #1a2436)',
            lineHeight: 1.65,
          }}
        >
          <MathText mode="llm-math" text={cleanMathText(item)} />
        </div>
      ))}
    </div>
  );
}

function MiniList({ items, title }: { items?: string[]; title?: string }) {
  const visibleItems = items?.map((item) => item.trim()).filter(Boolean) ?? [];
  if (!visibleItems.length) return null;

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {title ? <span className="stitch-inline-note">{title}</span> : null}
      <div style={{ display: 'grid', gap: 6 }}>
        {visibleItems.slice(0, 4).map((item, index) => (
          <div
            key={`${item}-${index}`}
            style={{
              display: 'grid',
              gridTemplateColumns: '10px 1fr',
              gap: 10,
              color: 'rgba(73, 88, 112, 0.94)',
              lineHeight: 1.55,
            }}
          >
            <span style={{ color: 'var(--stitch-accent, #8a4b2a)' }}>•</span>
            <MathText mode="llm-math" text={cleanMathText(item)} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Pill({ text, tone }: { text: string; tone?: 'warn' }) {
  return (
    <div
      style={{
        padding: '12px 14px',
        borderRadius: 16,
        fontSize: 13,
        lineHeight: 1.55,
        color: 'var(--stitch-ink, #1a2436)',
        background: tone === 'warn' ? 'rgba(251, 239, 221, 0.86)' : 'rgba(233, 238, 247, 0.82)',
        border: `1px solid ${tone === 'warn' ? 'rgba(183, 109, 52, 0.22)' : 'rgba(26, 36, 54, 0.08)'}`,
      }}
    >
      <MathText mode="llm-math" text={cleanMathText(text)} />
    </div>
  );
}
