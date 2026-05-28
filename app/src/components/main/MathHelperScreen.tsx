import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Camera, ChevronDown, FileUp, Lightbulb, Sparkles, Upload } from 'lucide-react';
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

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar contextIcon={<Sparkles size={12} />} contextLabel={`Class ${classLevel} Math`} />

      <PageIntro
        title="Solve"
        description="Paste a question, drop a screenshot, or upload a worksheet. Matheo will turn it into guided hints instead of a blunt final answer."
      />

      <Card>
        <CardHeader>
          <CardTitle>Ask your next problem</CardTitle>
          <CardDescription>
            The solver adapts hints around your class level, your recent struggles, and whether your own answer is already close.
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
              placeholder="Ask a question or paste it here..."
              rows={5}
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
              {busy ? 'Solving...' : 'Solve'}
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
        <div className="app-dropzone__title">Drop an image or document here</div>
        <p className="app-dropzone__description">
          OCR works with screenshots, photos, and PDFs. You can also paste from your clipboard directly.
        </p>
      </div>

      {error ? (
        <Card>
          <CardContent className="app-stack">
            <Badge variant="destructive">Solver issue</Badge>
            <div className="app-form-note" style={{ color: 'var(--app-danger)' }}>{error}</div>
          </CardContent>
        </Card>
      ) : null}

      <SectionHeading meta={solveResult ? `${solveResult.detected.chapter} · ${solveResult.detected.topic}` : 'Guided hints'} title="Tutor view" />

      {solveResult ? (
        <div className="app-solve-result">
          <Card>
            <CardContent className="app-solve-result__answer">
              <div className="app-inline-meta">
                <Badge variant="secondary">{`Class ${solveResult.detected.classLevel}`}</Badge>
                <Badge variant={resultTone(solveResult)}>{solveResult.isStudentCorrect == null ? 'Answer ready' : solveResult.isStudentCorrect ? 'Correct' : 'Needs review'}</Badge>
                <Badge variant="chip">{`${Math.round(solveResult.verification.confidence * 100)}% confidence`}</Badge>
              </div>
              <div className="app-solve-result__value">{solveResult.answer}</div>
              <div className="app-form-note">
                {`Verified via ${solveResult.verification.method.toUpperCase()} · ${solveResult.verification.isVerified ? 'checked' : 'best effort'}`}
              </div>
            </CardContent>
          </Card>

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

          <Card>
            <CardHeader>
              <CardTitle>Why this works</CardTitle>
              <CardDescription>{solveResult.detected.chapter}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="app-form-note" style={{ color: 'var(--app-text-soft)', fontSize: 14 }}>{solveResult.explanation}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Step path</CardTitle>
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

          {(solveResult.hints.length > 0 || solveResult.nextPractice.length > 0) ? (
            <Card>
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
        <EmptyState
          description="Once you solve a question, this space will switch into hints, explanation, and next-practice mode."
          title="No problem solved yet"
        />
      )}
    </AppScaffold>
  );
}
