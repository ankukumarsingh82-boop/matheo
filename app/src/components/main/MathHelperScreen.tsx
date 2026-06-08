import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Camera,
  ChevronDown,
  FileUp,
  Lightbulb,
  PenSquare,
  TriangleAlert,
  X,
} from 'lucide-react';
import { ocrSolveMathHelper, solveMathHelper, type MathHelperSolveResponse } from '../../lib/mathHelper';
import MathText from '../MathText';
import { AppScaffold } from './AppScaffold';
import { ConsentPromptCard } from './ConsentPromptCard';
import { TabBar } from './TabBar';

const classLevels = [7, 8, 9, 10, 11, 12];

type QueuedFile = {
  file: File;
  previewUrl: string | null;
};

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

export function MathHelperScreen() {
  const [classLevel, setClassLevel] = useState(12);
  const [question, setQuestion] = useState('');
  const [studentAnswer, setStudentAnswer] = useState('');
  const [solveResult, setSolveResult] = useState<MathHelperSolveResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queuedFilesRef = useRef<QueuedFile[]>([]);
  const queryClient = useQueryClient();

  const solve = useMutation({
    mutationFn: () =>
      solveMathHelper({
        classLevel,
        question,
        studentAnswer: studentAnswer.trim() || undefined,
      }),
    onSuccess: (data) => {
      setSolveResult(data);
      if (data.savedWrongNote) invalidateWrongNotes(queryClient);
      setError(null);
    },
    onError: (mutationError: unknown) => {
      setError(extractErrorMessage(mutationError) ?? 'Solver is unavailable right now. Please try again in a moment.');
    },
  });

  const ocrSolve = useMutation({
    mutationFn: (files: File[]) =>
      ocrSolveMathHelper({
        files,
        classLevel,
        studentAnswer: studentAnswer.trim() || undefined,
      }),
    onSuccess: (data) => {
      const extractedQuestion = data.extracted?.question?.trim();
      const extractedAnswer = data.extracted?.studentAnswer?.trim();
      setQuestion(extractedQuestion || data.extractedText);
      if (!studentAnswer.trim() && extractedAnswer) {
        setStudentAnswer(extractedAnswer);
      }
      setSolveResult(data.result);
      if (data.savedWrongNote) invalidateWrongNotes(queryClient);
      setError(null);
      clearQueuedFiles();
    },
    onError: (mutationError: unknown) => {
      setError(extractErrorMessage(mutationError) ?? 'OCR solve is unavailable right now. Please try again in a moment.');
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

  function releaseQueuedFiles(items: QueuedFile[]) {
    items.forEach((item) => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    });
  }

  function queueFiles(files: File[]) {
    const accepted = files.filter((file) => file.type.startsWith('image/') || file.type === 'application/pdf');
    if (!accepted.length) return;

    setError(null);
    setQueuedFiles((current) => [
      ...current,
      ...accepted.map((file) => ({
        file,
        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      })),
    ]);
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

  function uploadQueuedFiles() {
    if (!queuedFiles.length) return;
    setError(null);
    ocrSolve.mutate(queuedFiles.map((item) => item.file));
  }

  const busy = solve.isPending || ocrSolve.isPending;
  const solveSteps = solveResult ? buildSolveSteps(solveResult) : [];
  const cueList = solveResult
    ? [
        {
          title: 'Main cue',
          body: solveResult.hints[0] ?? solveResult.personalizedLearning ?? 'Anchor the setup before expanding the algebra.',
          icon: <Lightbulb size={18} />,
        },
        {
          title: 'Watch-out',
          body:
            solveResult.verification.caution ??
            solveResult.mistakeDiagnosis ??
            'Check definitions, units, and sign assumptions before moving on.',
          icon: <TriangleAlert size={18} />,
        },
        {
          title: 'Hint strategy',
          body: solveResult.hints[1] ?? solveResult.explanation,
          icon: <PenSquare size={18} />,
        },
      ]
    : [
        {
          title: 'Main cue',
          body: 'Establish the chapter lens first.',
          icon: <Lightbulb size={18} />,
        },
        {
          title: 'Watch-out',
          body: 'Check the variable, unit, and hidden assumptions.',
          icon: <TriangleAlert size={18} />,
        },
        {
          title: 'Hint strategy',
          body: 'The next hint appears after you submit.',
          icon: <PenSquare size={18} />,
        },
      ];

  return (
    <AppScaffold footer={<TabBar />}>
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
                  Snap photo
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
                  onClick={() => solve.mutate()}
                  type="button"
                >
                  {busy ? 'Solving...' : 'Solve'}
                  <ArrowRight size={16} />
                </button>
              </div>

              <input
                accept="image/*,application/pdf"
                multiple
                onChange={(event) => queueFiles(Array.from(event.target.files ?? []))}
                ref={fileInputRef}
                style={{ display: 'none' }}
                type="file"
              />

              {queuedFiles.length ? (
                <div
                  className="stitch-upload-queue"
                  style={{
                    display: 'grid',
                    gap: 12,
                    borderTop: '1px solid var(--stitch-line, rgba(26, 36, 54, 0.12))',
                    paddingTop: 14,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div className="stitch-inline-note">
                      {ocrSolve.isPending
                        ? `Reading ${queuedFiles.length} upload${queuedFiles.length > 1 ? 's' : ''}...`
                        : 'Uploads stay queued until you start OCR.'}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        className="stitch-link-button stitch-link-button--muted"
                        disabled={busy}
                        onClick={clearQueuedFiles}
                        type="button"
                      >
                        Clear
                      </button>
                      <button
                        className="stitch-link-button"
                        disabled={busy || queuedFiles.length === 0}
                        onClick={uploadQueuedFiles}
                        type="button"
                      >
                        {ocrSolve.isPending ? 'Uploading...' : `Upload ${queuedFiles.length}`}
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                      gap: 10,
                    }}
                  >
                    {queuedFiles.map((item, index) => (
                      <div
                        key={`${item.file.name}-${index}`}
                        style={{
                          position: 'relative',
                          border: '1px solid var(--stitch-line, rgba(26, 36, 54, 0.12))',
                          borderRadius: 16,
                          overflow: 'hidden',
                          background: 'rgba(255, 255, 255, 0.88)',
                        }}
                      >
                        <button
                          aria-label={`Remove ${item.file.name}`}
                          onClick={() => removeQueuedFile(index)}
                          style={{
                            position: 'absolute',
                            top: 8,
                            right: 8,
                            width: 28,
                            height: 28,
                            borderRadius: 999,
                            border: '1px solid rgba(26, 36, 54, 0.12)',
                            background: 'rgba(255, 255, 255, 0.92)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                          type="button"
                        >
                          <X size={14} />
                        </button>
                        {item.previewUrl ? (
                          <img
                            alt="Queued problem preview"
                            src={item.previewUrl}
                            style={{
                              display: 'block',
                              width: '100%',
                              height: 120,
                              objectFit: 'contain',
                              background: 'rgba(244, 247, 251, 0.8)',
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              height: 120,
                              display: 'grid',
                              placeItems: 'center',
                              fontSize: 13,
                              color: 'rgba(73, 88, 112, 0.82)',
                              background: 'rgba(244, 247, 251, 0.8)',
                            }}
                          >
                            PDF
                          </div>
                        )}
                        <div
                          className="stitch-inline-note"
                          style={{
                            padding: '10px 12px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.file.name}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {error ? <div className="stitch-inline-error">{error}</div> : null}
            </section>

            <section className="stitch-solver-path">
              <div className="stitch-card-title">
                <PenSquare size={18} />
                <h2>Path</h2>
              </div>

              <div className="stitch-step-list">
                {(solveSteps.length > 0
                  ? solveSteps
                  : [
                      {
                        title: 'Spot the chapter lens',
                        body: 'Identify the topic before writing equations.',
                      },
                      {
                        title: 'Use the strongest hint',
                        body: 'The next move appears once the solver has context.',
                      },
                    ]
                ).map((step, index) => (
                  <div key={`${step.title}-${index}`} className="stitch-step-card">
                    <div className="stitch-step-card__index">{index + 1}</div>
                    <div className="stitch-step-card__body">
                      <h3>{step.title}</h3>
                      <p>{step.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {solveResult ? <SolveResultPanel data={solveResult} /> : null}
          </div>

          <div className="stitch-solver-grid__side">
            <section className="stitch-brief-card">
              <div className="stitch-card-title">
                <span className="stitch-brief-card__seal">✦</span>
                <h2>Brief</h2>
              </div>
              <p className="stitch-brief-card__quote">
                {solveResult?.personalizedLearning
                  ? `“${solveResult.personalizedLearning}”`
                  : '“Add the problem to get a verified next move.”'}
              </p>
              <div className="stitch-brief-card__status">
                <span>Answer status</span>
                <strong>
                  {solveResult ? (solveResult.verification.isVerified ? 'Verified' : 'Needs revision') : 'Awaiting input'}
                </strong>
              </div>
            </section>

            <section className="stitch-surface-card">
              <div className="stitch-card-title">
                <CircleHelpIcon />
                <h2>Support Cues</h2>
              </div>
              <div className="stitch-cue-list">
                {cueList.map((cue, index) => (
                  <div key={`${cue.title}-${index}`} className="stitch-cue-item">
                    <div className="stitch-cue-item__icon">{cue.icon}</div>
                    <div className="stitch-cue-item__body">
                      <span>{cue.title}</span>
                      <p>{cue.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {solveResult ? (
              <section className="stitch-surface-card">
                <div className="stitch-card-title">
                  <Lightbulb size={18} />
                  <h2>Next Practice</h2>
                </div>
                <MiniList items={solveResult.nextPractice} />
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </AppScaffold>
  );
}

function invalidateWrongNotes(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ['wn-list'] });
  queryClient.invalidateQueries({ queryKey: ['wn-stats'] });
  queryClient.invalidateQueries({ queryKey: ['wn-recent'] });
}

function CircleHelpIcon() {
  return (
    <span className="stitch-circle-icon" aria-hidden="true">
      i
    </span>
  );
}

function SolveResultPanel({ data }: { data: MathHelperSolveResponse }) {
  const checked = data.isStudentCorrect !== undefined && data.isStudentCorrect !== null;
  const allStudentStepsPresent = isCompleteStepwiseMarking(data.stepwiseMarking);

  return (
    <section className="stitch-surface-card" style={{ display: 'grid', gap: 16 }}>
      <div className="stitch-card-title">
        <Lightbulb size={18} />
        <h2>Verified Answer</h2>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        <span className="stitch-inline-note">{`${data.detected.chapter} · ${data.detected.topic}`}</span>
        <div style={{ fontSize: '1.65rem', lineHeight: 1.2, color: 'var(--stitch-ink, #1a2436)' }}>
          <MathText text={data.answer} />
        </div>
        {checked ? (
          <div className="stitch-inline-note">
            {data.isStudentCorrect ? 'Your answer matches the verified result.' : 'Your answer needs another pass.'}
          </div>
        ) : null}
      </div>

      <MarkingFeedback marking={data.stepwiseMarking} />

      {!allStudentStepsPresent ? <StepList items={data.steps} /> : null}

      {!data.steps.length && data.explanation ? (
        <div style={{ color: 'rgba(73, 88, 112, 0.94)', lineHeight: 1.7 }}>
          <MathText text={data.explanation} />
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
        {allPresent ? 'All required steps are present for full descriptive-answer marks.' : marking.overallFeedback}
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
          <MathText text={item} />
        </div>
      ))}
    </div>
  );
}

function MiniList({ items, title }: { items?: string[]; title?: string }) {
  if (!items?.length) return null;

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {title ? <span className="stitch-inline-note">{title}</span> : null}
      <div style={{ display: 'grid', gap: 6 }}>
        {items.slice(0, 4).map((item, index) => (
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
            <span>{item}</span>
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
      {text}
    </div>
  );
}
