import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowRight,
  Camera,
  ChevronDown,
  FileUp,
  Lightbulb,
  ScanText,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  ocrSolveMathHelper,
  solveMathHelper,
  type MathHelperSolveResponse,
} from '../../lib/mathHelper';
import {
  AppScaffold,
  AppTopBar,
  EmptyState,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { TabBar } from './TabBar';

const classLevels = [7, 8, 9, 10, 11, 12];

function extractErrorMessage(error: unknown) {
  const data = (error as { response?: { data?: any } })?.response?.data;
  const message = data?.error?.message ?? data?.message ?? (error as Error)?.message;
  if (Array.isArray(message)) return message.join('; ');
  return typeof message === 'string' ? message : null;
}

function resultTone(data: MathHelperSolveResponse) {
  if (data.isStudentCorrect == null) return 'warning';
  return data.isStudentCorrect ? 'success' : 'destructive';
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
    {
      title: 'Lock in the logic',
      body: data.explanation,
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
  const solveConcepts = solveResult?.detected.concepts?.slice(0, 5) ?? [];
  const solveFrame = solveResult
    ? [solveResult.detected.chapter, solveResult.detected.topic].filter(Boolean).join(' · ')
    : null;

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar contextIcon={<Sparkles size={12} />} contextLabel={`Class ${classLevel} Math`} />

      <PageIntro
        title="Solve"
        description="Use the solver like a live desk partner: bring a question, bring your attempt, and let the system respond with chapter-aware hints instead of a dead-end answer dump."
      />

      <div className="app-solve-shell">
        <div className="app-solve-main">
          <Card className="app-solve-hero">
            <CardHeader>
              <CardTitle>Current problem</CardTitle>
              <CardDescription>
                Bring the exact question and your own attempt. The solver keeps the chapter context, the likely slip, and the next move tied together in one lane.
              </CardDescription>
            </CardHeader>
            <CardContent className="app-solve-composer">
              <div className="app-field-grid">
                <div className="app-field">
                  <label className="app-field__label">Class</label>
                  <div className="app-select-wrap">
                    <select
                      className="app-select"
                      onChange={(event) => setClassLevel(Number(event.target.value))}
                      value={classLevel}
                    >
                      {classLevels.map((value) => (
                        <option key={value} value={value}>
                          {`Class ${value}`}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="app-select-icon" size={16} />
                  </div>
                </div>
                <div className="app-field">
                  <label className="app-field__label">Your answer</label>
                  <Input
                    onChange={(event) => setStudentAnswer(event.target.value)}
                    placeholder="Optional"
                    value={studentAnswer}
                  />
                </div>
              </div>

              <div className="app-field">
                <label className="app-field__label">Question</label>
                <Textarea
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder="Paste the full problem, type the doubt, or drop the worksheet wording here..."
                  rows={7}
                  value={question}
                />
              </div>

              <div className="app-action-row">
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  size="default"
                  type="button"
                  variant="outline"
                >
                  <Camera size={16} />
                  Snap photo
                </Button>
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  size="default"
                  type="button"
                  variant="secondary"
                >
                  <FileUp size={16} />
                  Upload PDF
                </Button>
                <Button
                  fullWidth
                  onClick={() => solve.mutate()}
                  size="lg"
                  type="button"
                  variant="default"
                  disabled={question.trim().length < 3 || busy}
                >
                  {busy ? 'Solving...' : 'Solve with context'}
                  <ArrowRight size={16} />
                </Button>
              </div>

              {uploadName ? (
                <div className="app-inline-meta">
                  <Badge variant="secondary">{uploadName}</Badge>
                  <span className="app-form-note">{ocrSolve.isPending ? 'Reading your upload...' : 'Latest upload ready'}</span>
                </div>
              ) : null}

              <input
                accept="image/*,application/pdf"
                onChange={(event) => handleOcrFile(event.target.files?.[0] ?? null)}
                ref={fileInputRef}
                style={{ display: 'none' }}
                type="file"
              />
            </CardContent>
          </Card>

          <div
            className="app-dropzone"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              handleOcrFile(event.dataTransfer.files?.[0] ?? null);
            }}
          >
            <div className="app-dropzone__icon">
              <Upload size={22} />
            </div>
            <div className="app-dropzone__title">Drop a worksheet, screenshot, or PDF here</div>
            <p className="app-dropzone__description">
              OCR works with screenshots, photos, and PDFs. You can also paste from your clipboard directly.
            </p>
          </div>

          {solveResult ? (
            <div className="app-solve-detail-grid">
              <Card>
                <CardHeader>
                  <CardTitle>Detected lane</CardTitle>
                  <CardDescription>{solveFrame}</CardDescription>
                </CardHeader>
                <CardContent className="app-panel-stack">
                  <div className="app-inline-meta">
                    <Badge variant="secondary">{`Class ${solveResult.detected.classLevel}`}</Badge>
                    {solveConcepts.length > 0
                      ? solveConcepts.map((concept) => (
                        <Badge key={concept} variant="chip">
                          {concept}
                        </Badge>
                      ))
                      : <Badge variant="chip">Concept map pending</Badge>}
                  </div>
                  <p className="app-form-note" style={{ color: 'var(--app-text-soft)', fontSize: 14 }}>
                    {solveResult.personalizedLearning ?? solveResult.explanation}
                  </p>
                  {solveResult.verification.caution ? (
                    <div className="app-inline-meta">
                      <Badge variant="warning">Watch for this</Badge>
                      <span className="app-form-note">{solveResult.verification.caution}</span>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Solution path</CardTitle>
                  <CardDescription>Use these prompts to replay the logic on your own.</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="app-step-list">
                    {solveSteps.map((step, index) => (
                      <div key={`${step.title}-${index}`} className="app-step">
                        <div className="app-step__index">{index + 1}</div>
                        <div className="app-step__title">{step.title}</div>
                        <div className="app-step__body">{step.body}</div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="app-solve-detail-grid__wide">
                <CardHeader>
                  <CardTitle>Why this works</CardTitle>
                  <CardDescription>Keep this explanation close to the algebra, not separate from it.</CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="app-form-note" style={{ color: 'var(--app-text-soft)', fontSize: 14 }}>
                    {solveResult.explanation}
                  </p>
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>

        <div className="app-solve-side">
          {error ? (
            <Card>
              <CardContent className="app-stack">
                <Badge variant="destructive">Solver issue</Badge>
                <div className="app-form-note" style={{ color: 'var(--app-danger)' }}>{error}</div>
              </CardContent>
            </Card>
          ) : null}

          <Card className="app-solve-assist-card">
            <CardContent className="app-panel-stack">
              <SectionHeading
                meta={solveResult ? `${solveResult.detected.chapter} · ${solveResult.detected.topic}` : 'Guided hints'}
                title="Tutor view"
              />

              {solveResult ? (
                <div className="app-solve-result">
                  <div className="app-solve-result__answer">
                    <div className="app-inline-meta">
                      <Badge variant="secondary">{`Class ${solveResult.detected.classLevel}`}</Badge>
                      <Badge variant={resultTone(solveResult)}>
                        {solveResult.isStudentCorrect == null ? 'Answer ready' : solveResult.isStudentCorrect ? 'Correct' : 'Needs review'}
                      </Badge>
                      <Badge variant="chip">{`${Math.round(solveResult.verification.confidence * 100)}% confidence`}</Badge>
                    </div>
                    <div className="app-solve-result__value">{solveResult.answer}</div>
                    <div className="app-form-note">
                      {`Verified via ${solveResult.verification.method.toUpperCase()} · ${solveResult.verification.isVerified ? 'checked' : 'best effort'}`}
                    </div>
                  </div>

                  <div className="app-insight">
                    <div className="app-insight__icon">
                      <Lightbulb size={18} />
                    </div>
                    <div>
                      <div className="app-insight__eyebrow">Tutor insight</div>
                      <div className="app-insight__text">
                        {solveResult.personalizedLearning ?? solveResult.hints[0] ?? 'Start by naming the concept before moving to the algebra.'}
                      </div>
                    </div>
                  </div>

                  {(solveResult.hints.length > 0 || solveResult.nextPractice.length > 0) ? (
                    <Card className="app-solve-sidecard">
                      <CardHeader>
                        <CardTitle>Keep going</CardTitle>
                        <CardDescription>One more hint and a few next-problem suggestions.</CardDescription>
                      </CardHeader>
                      <CardContent className="app-stack">
                        {solveResult.hints.length > 0 ? (
                          <div className="app-compact-list">
                            {solveResult.hints.slice(0, 3).map((hint, index) => (
                              <div key={`${hint}-${index}`} className="app-compact-item">
                                <div className="app-compact-item__dot" />
                                <div className="app-compact-item__text">{hint}</div>
                              </div>
                            ))}
                          </div>
                        ) : null}

                        {solveResult.nextPractice.length > 0 ? (
                          <div className="app-inline-meta">
                            {solveResult.nextPractice.slice(0, 3).map((item, index) => (
                              <Badge key={`${item}-${index}`} variant="chip">
                                {item}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                      </CardContent>
                    </Card>
                  ) : null}
                </div>
              ) : (
                <div className="app-panel-stack">
                  <EmptyState
                    description="Once you solve a question, this side switches into hints, explanation, and next-practice mode."
                    title="No problem solved yet"
                  />
                  <Card className="app-solve-sidecard">
                    <CardContent className="app-panel-stack">
                      <SectionHeading meta="flow" title="How this lane works" />
                      <div className="app-focus-list">
                        <div className="app-focus-item">
                          <div className="app-focus-item__dot" style={{ background: 'var(--app-primary)' }} />
                          <div className="app-focus-item__body">
                            <div className="app-focus-item__title">Paste or scan the problem</div>
                            <div className="app-focus-item__meta">Text, screenshot, and PDF questions can all enter the same solver lane.</div>
                          </div>
                        </div>
                        <div className="app-focus-item">
                          <div className="app-focus-item__dot" style={{ background: 'var(--app-accent)' }} />
                          <div className="app-focus-item__body">
                            <div className="app-focus-item__title">Bring your own attempt</div>
                            <div className="app-focus-item__meta">If you already tried it, the hints become more diagnostic instead of generic.</div>
                          </div>
                        </div>
                        <div className="app-focus-item">
                          <div className="app-focus-item__dot" style={{ background: 'var(--app-success)' }} />
                          <div className="app-focus-item__body">
                            <div className="app-focus-item__title">Replay the logic</div>
                            <div className="app-focus-item__meta">Every solved problem should leave behind a next-practice trail and a clearer chapter lens.</div>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="app-solve-sidecard">
            <CardContent className="app-panel-stack">
              <SectionHeading meta="ocr ready" title="Input shortcuts" />
              <div className="app-focus-list">
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-primary)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Drop from clipboard</div>
                    <div className="app-focus-item__meta">Paste screenshots directly and the OCR lane will pick them up.</div>
                  </div>
                </div>
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-accent)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Use PDFs for worksheets</div>
                    <div className="app-focus-item__meta">The upload lane is designed for printed assignments, not just single problems.</div>
                  </div>
                </div>
              </div>
              <Button onClick={() => fileInputRef.current?.click()} variant="subtle">
                <ScanText size={16} />
                Open OCR upload
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppScaffold>
  );
}
