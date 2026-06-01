import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowRight,
  Camera,
  ChevronDown,
  FileUp,
  Lightbulb,
  PenSquare,
  TriangleAlert,
} from 'lucide-react';
import { ocrSolveMathHelper, solveMathHelper, type MathHelperSolveResponse } from '../../lib/mathHelper';
import { AppScaffold } from './AppScaffold';
import { TabBar } from './TabBar';

const classLevels = [7, 8, 9, 10, 11, 12];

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
      body: data.mistakeDiagnosis ?? data.hints[1] ?? data.verification.caution ?? 'No major mistake pattern was detected on this one.',
    },
  ];

  return parts.filter((step, index, array) => step.body && array.findIndex((item) => item.body === step.body) === index);
}

export function MathHelperScreen() {
  const [classLevel, setClassLevel] = useState(12);
  const [question, setQuestion] = useState('');
  const [studentAnswer, setStudentAnswer] = useState('');
  const [solveResult, setSolveResult] = useState<MathHelperSolveResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadName, setUploadName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const solve = useMutation({
    mutationFn: () =>
      solveMathHelper({
        classLevel,
        question,
        studentAnswer: studentAnswer.trim() || undefined,
      }),
    onSuccess: (data) => {
      setSolveResult(data);
      setError(null);
    },
    onError: (mutationError: unknown) => {
      setError(extractErrorMessage(mutationError) ?? 'Solver is unavailable right now. Please try again in a moment.');
    },
  });

  const ocrSolve = useMutation({
    mutationFn: (file: File) =>
      ocrSolveMathHelper({
        file,
        classLevel,
        studentAnswer: studentAnswer.trim() || undefined,
      }),
    onSuccess: (data) => {
      setQuestion(data.extractedText);
      setSolveResult(data.result);
      setError(null);
    },
    onError: (mutationError: unknown) => {
      setError(extractErrorMessage(mutationError) ?? 'OCR solve is unavailable right now. Please try again in a moment.');
    },
  });

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const pasted = Array.from(event.clipboardData?.files ?? []).find((file) => file.type.startsWith('image/'));
      if (pasted) handleOcrFile(pasted);
    };

    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  function handleOcrFile(file: File | null) {
    if (!file) return;
    setUploadName(file.name);
    setError(null);
    ocrSolve.mutate(file);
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
        body: solveResult.verification.caution ?? solveResult.mistakeDiagnosis ?? 'Check definitions, units, and sign assumptions before moving on.',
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

        <div className="stitch-solver-grid">
          <div className="stitch-solver-grid__main">
            <section
              className="stitch-surface-card stitch-solver-composer"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                handleOcrFile(event.dataTransfer.files?.[0] ?? null);
              }}
            >
              <div className="stitch-solver-composer__chips">
                <span className="stitch-pill">{`Class ${classLevel}`}</span>
              </div>

              <textarea
                className="stitch-solver-composer__textarea"
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Paste the problem here..."
                rows={6}
                value={question}
              />

              <label className="stitch-input-label" htmlFor="student-answer">Your answer</label>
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
                <button className="stitch-link-button stitch-link-button--muted" onClick={() => fileInputRef.current?.click()} type="button">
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

              {uploadName ? <div className="stitch-inline-note">{ocrSolve.isPending ? 'Reading your upload...' : uploadName}</div> : null}
              {error ? <div className="stitch-inline-error">{error}</div> : null}

              <input
                accept="image/*,application/pdf"
                onChange={(event) => handleOcrFile(event.target.files?.[0] ?? null)}
                ref={fileInputRef}
                style={{ display: 'none' }}
                type="file"
              />
            </section>

            <section className="stitch-solver-path">
              <div className="stitch-card-title">
                <PenSquare size={18} />
                <h2>Path</h2>
              </div>

              <div className="stitch-step-list">
                {(solveSteps.length > 0 ? solveSteps : [
                  {
                    title: 'Spot the chapter lens',
                    body: 'Identify the topic before writing equations.',
                  },
                  {
                    title: 'Use the strongest hint',
                    body: 'The next move appears once the solver has context.',
                  },
                ]).map((step, index) => (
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
                <strong>{solveResult ? (solveResult.verification.isVerified ? 'Verified' : 'Needs revision') : 'Awaiting input'}</strong>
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
          </div>
        </div>
      </div>
    </AppScaffold>
  );
}

function CircleHelpIcon() {
  return (
    <span className="stitch-circle-icon" aria-hidden="true">
      i
    </span>
  );
}
