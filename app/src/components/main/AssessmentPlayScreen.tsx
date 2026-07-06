import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lightbulb } from 'lucide-react';
import {
  fetchAssessmentSession,
  recordAssessmentEvent,
  requestAssessmentHint,
  startAssessmentSession,
  submitAssessmentAnswer,
  submitAssessmentAnswerWithFiles,
  submitAssessmentSession,
  type AssessmentAnswerResponse,
} from '../../lib/mathHelper';
import MathText from '../MathText';
import {
  AssessmentWorkUpload,
  mergeWorkUploads,
  releaseWorkUploads,
  type QueuedWorkUpload,
} from './AssessmentWorkUpload';
import { TabBar } from './TabBar';
import { AppScaffold } from './AppScaffold';
import { Button } from '@/components/ui/button';

const STORAGE_PREFIX = 'mathema.assessment.';
const LETTERS = ['A', 'B', 'C', 'D', 'E'];

type QuestionState = {
  locked: boolean;
  attemptNo: number;
  lastFeedback: AssessmentAnswerResponse | null;
};

type DescriptiveDraft = {
  studentWork: string;
  hintsUsed: number;
  revealedHints: string[];
};

type PersistedDescriptiveState = {
  questionIdx: number;
  drafts: Record<number, DescriptiveDraft>;
};

function formatTimer(totalSec: number) {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function emptyDraft(): DescriptiveDraft {
  return { studentWork: '', hintsUsed: 0, revealedHints: [] };
}

function StepwiseMarkingPanel({
  marking,
}: {
  marking: AssessmentAnswerResponse['stepwiseMarking'];
}) {
  if (!marking) return null;
  const missing = marking.missingSteps ?? [];
  const satisfied = marking.satisfiedSteps ?? [];
  return (
    <div className="stitch-assessment-feedback stitch-assessment-feedback--marking">
      <p>
        <strong>{marking.awardedMarks ?? 0}/{marking.totalMarks ?? 0} marks</strong>
        {marking.overallFeedback && (
          <> — <MathText text={marking.overallFeedback} /></>
        )}
      </p>
      {missing.length > 0 && (
        <div>
          <span className="stitch-assessment-feedback__label">Steps to add</span>
          {missing.map((step, i) => (
            <div key={i}><MathText text={step} /></div>
          ))}
        </div>
      )}
      {satisfied.length > 0 && (
        <div>
          <span className="stitch-assessment-feedback__label">Steps present</span>
          {satisfied.map((step, i) => (
            <div key={i}><MathText text={step} /></div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AssessmentPlayScreen() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const sessionQuery = useQuery({
    queryKey: ['assessment-session', sessionId],
    queryFn: () => fetchAssessmentSession(sessionId!),
    enabled: !!sessionId,
  });

  const [questionIdx, setQuestionIdx] = useState(0);
  const [choiceIndex, setChoiceIndex] = useState<number | null>(null);
  const [studentWork, setStudentWork] = useState('');
  const [workUploads, setWorkUploads] = useState<QueuedWorkUpload[]>([]);
  const [descriptiveDrafts, setDescriptiveDrafts] = useState<Record<number, DescriptiveDraft>>({});
  const [draftUploads, setDraftUploads] = useState<Record<number, QueuedWorkUpload[]>>({});
  const [revealedHints, setRevealedHints] = useState<string[]>([]);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [hintBusy, setHintBusy] = useState(false);
  const [submitStage, setSubmitStage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [questionStates, setQuestionStates] = useState<Record<number, QuestionState>>({});
  const [elapsedSec, setElapsedSec] = useState(0);
  const questionStartedAt = useRef(Date.now());
  const sessionStartedAt = useRef<number | null>(null);

  const session = sessionQuery.data;
  const questions = session?.questions ?? [];
  const current = questions[questionIdx] ?? null;
  const qState = questionStates[questionIdx];

  const isDescriptiveOnly = useMemo(
    () => questions.length > 0 && questions.every((q) => q.questionType === 'FREE_RESPONSE'),
    [questions],
  );

  const saveCurrentDescriptiveDraft = useCallback(() => {
    if (!current || !isDescriptiveOnly) return;
    const index = current.questionIndex;
    setDescriptiveDrafts((prev) => ({
      ...prev,
      [index]: { studentWork, hintsUsed, revealedHints },
    }));
    setDraftUploads((prev) => ({
      ...prev,
      [index]: workUploads,
    }));
  }, [current, isDescriptiveOnly, studentWork, hintsUsed, revealedHints, workUploads]);

  const loadDescriptiveDraft = useCallback((index: number) => {
    const draft = descriptiveDrafts[index] ?? emptyDraft();
    const uploads = draftUploads[index] ?? [];
    setStudentWork(draft.studentWork);
    setHintsUsed(draft.hintsUsed);
    setRevealedHints(draft.revealedHints);
    releaseWorkUploads(workUploads);
    setWorkUploads(uploads);
  }, [descriptiveDrafts, draftUploads, workUploads]);

  const persistDescriptiveLocal = useCallback((drafts: Record<number, DescriptiveDraft>, idx: number) => {
    if (!sessionId) return;
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${sessionId}.descriptive`, JSON.stringify({ questionIdx: idx, drafts } satisfies PersistedDescriptiveState));
    } catch { /* ignore */ }
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || !session) return;
    if (session.status === 'GENERATED') {
      startAssessmentSession(sessionId).then(() => {
        sessionStartedAt.current = Date.now();
        qc.invalidateQueries({ queryKey: ['assessment-session', sessionId] });
      }).catch(() => { /* session may already be in progress */ });
    } else if (session.startedAt && !sessionStartedAt.current) {
      sessionStartedAt.current = new Date(session.startedAt).getTime();
    }
  }, [session, sessionId, qc]);

  useEffect(() => {
    if (!sessionId) return;
    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${sessionId}.descriptive`);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedDescriptiveState;
        if (parsed.drafts) setDescriptiveDrafts(parsed.drafts);
        if (typeof parsed.questionIdx === 'number') setQuestionIdx(parsed.questionIdx);
      }
    } catch { /* ignore */ }
  }, [sessionId]);

  useEffect(() => {
    questionStartedAt.current = Date.now();
    setChoiceIndex(null);
    setErr(null);
    setSubmitStage(null);

    if (!isDescriptiveOnly) {
      setStudentWork('');
      releaseWorkUploads(workUploads);
      setWorkUploads([]);
      setRevealedHints([]);
      setHintsUsed(0);
    } else {
      loadDescriptiveDraft(questions[questionIdx]?.questionIndex ?? questionIdx);
    }

    if (sessionId && current) {
      recordAssessmentEvent(sessionId, {
        eventType: 'assessment.question_viewed',
        payload: { questionIndex: current.questionIndex },
      }).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload draft per question
  }, [questionIdx, sessionId, current?.questionIndex, isDescriptiveOnly]);

  useEffect(() => {
    if (!session?.timeLimitSec) return;
    const tick = () => {
      const start = sessionStartedAt.current ?? Date.now();
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [session?.timeLimitSec, session?.startedAt]);

  const remainingSec = useMemo(() => {
    if (!session?.timeLimitSec) return null;
    return Math.max(0, session.timeLimitSec - elapsedSec);
  }, [session?.timeLimitSec, elapsedSec]);

  const persistLocal = useCallback((states: Record<number, QuestionState>, idx: number) => {
    if (!sessionId) return;
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${sessionId}`, JSON.stringify({ questionIdx: idx, questionStates: states }));
    } catch { /* ignore */ }
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || isDescriptiveOnly) return;
    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${sessionId}`);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { questionIdx?: number; questionStates?: Record<number, QuestionState> };
      if (typeof parsed.questionIdx === 'number') setQuestionIdx(parsed.questionIdx);
      if (parsed.questionStates) setQuestionStates(parsed.questionStates);
    } catch { /* ignore */ }
  }, [sessionId, isDescriptiveOnly]);

  function goToQuestion(idx: number) {
    if (isDescriptiveOnly) {
      saveCurrentDescriptiveDraft();
      persistDescriptiveLocal(
        {
          ...descriptiveDrafts,
          [current?.questionIndex ?? questionIdx]: { studentWork, hintsUsed, revealedHints },
        },
        idx,
      );
    }
    setQuestionIdx(idx);
  }

  function hasDescriptiveAnswer(index: number) {
    const draft = descriptiveDrafts[index];
    const uploads = draftUploads[index] ?? [];
    if (index === current?.questionIndex) {
      return !!studentWork.trim() || workUploads.length > 0 || uploads.length > 0;
    }
    return !!draft?.studentWork?.trim() || uploads.length > 0;
  }

  async function handleRequestHint() {
    if (!sessionId || !current || hintBusy || busy) return;
    setHintBusy(true);
    setErr(null);
    try {
      const result = await requestAssessmentHint(sessionId, current.questionIndex);
      setHintsUsed(result.hintsUsed);
      setRevealedHints((prev) => [...prev, result.hint]);
      saveCurrentDescriptiveDraft();
    } catch (e: unknown) {
      const message = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setErr(typeof message === 'string' ? message : 'Could not load hint.');
    } finally {
      setHintBusy(false);
    }
  }

  async function handleSubmitMcq() {
    if (!sessionId || !current || busy || qState?.locked) return;
    if (choiceIndex == null) {
      setErr('Select an option before submitting.');
      return;
    }

    setBusy(true);
    setErr(null);
    const durationSec = Math.max(1, Math.round((Date.now() - questionStartedAt.current) / 1000));

    try {
      const result = await submitAssessmentAnswer(sessionId, {
        questionIndex: current.questionIndex,
        choiceIndex,
        durationSec,
      });

      const nextStates = {
        ...questionStates,
        [current.questionIndex]: {
          locked: result.locked,
          attemptNo: result.attemptNo,
          lastFeedback: result,
        },
      };
      setQuestionStates(nextStates);
      persistLocal(nextStates, questionIdx);

      if (!result.isCorrect) {
        qc.invalidateQueries({ queryKey: ['wn-list'] });
        qc.invalidateQueries({ queryKey: ['dashboard'] });
      }
    } catch (e: unknown) {
      const message = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setErr(typeof message === 'string' ? message : 'Could not submit answer.');
    } finally {
      setBusy(false);
    }
  }

  async function handleFinish() {
    if (!sessionId || busy) return;

    if (!isDescriptiveOnly) {
      setBusy(true);
      try {
        await submitAssessmentSession(sessionId, { durationSec: elapsedSec });
        try { localStorage.removeItem(`${STORAGE_PREFIX}${sessionId}`); } catch { /* ignore */ }
        navigate(`/app/mocks/assessment-result/${sessionId}`, { replace: true });
      } catch (e: unknown) {
        const message = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
        setErr(typeof message === 'string' ? message : 'Could not submit test.');
        setBusy(false);
      }
      return;
    }

    saveCurrentDescriptiveDraft();
    const mergedDrafts = {
      ...descriptiveDrafts,
      [current!.questionIndex]: { studentWork, hintsUsed, revealedHints },
    };
    const mergedUploads = {
      ...draftUploads,
      [current!.questionIndex]: workUploads,
    };

    setBusy(true);
    setErr(null);
    setSubmitStage('Grading your answers…');

    const perQuestionSec = Math.max(1, Math.floor(elapsedSec / Math.max(questions.length, 1)));

    try {
      const typedAnswers: Array<{ questionIndex: number; studentWork: string; durationSec: number }> = [];

      for (const q of questions) {
        const uploads = mergedUploads[q.questionIndex] ?? [];
        const draft = mergedDrafts[q.questionIndex];
        const work = draft?.studentWork?.trim() ?? '';

        if (uploads.length > 0) {
          setSubmitStage(`Reading work for Q${q.questionIndex + 1}…`);
          await submitAssessmentAnswerWithFiles(sessionId, {
            files: uploads.map((item) => item.file),
            questionIndex: q.questionIndex,
            studentWork: work || undefined,
            durationSec: perQuestionSec,
          });
        } else if (work) {
          typedAnswers.push({
            questionIndex: q.questionIndex,
            studentWork: work,
            durationSec: perQuestionSec,
          });
        }
      }

      setSubmitStage('Finalising your score…');
      await submitAssessmentSession(sessionId, {
        durationSec: elapsedSec,
        descriptiveAnswers: typedAnswers,
      });

      try {
        localStorage.removeItem(`${STORAGE_PREFIX}${sessionId}`);
        localStorage.removeItem(`${STORAGE_PREFIX}${sessionId}.descriptive`);
      } catch { /* ignore */ }
      navigate(`/app/mocks/assessment-result/${sessionId}`, { replace: true });
    } catch (e: unknown) {
      const message = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setErr(typeof message === 'string' ? message : 'Could not submit test.');
      setBusy(false);
      setSubmitStage(null);
    }
  }

  if (!sessionId) {
    return (
      <AppScaffold footer={<TabBar />}>
        <div className="stitch-page"><p>Invalid session.</p></div>
      </AppScaffold>
    );
  }

  if (sessionQuery.isLoading) {
    return (
      <AppScaffold footer={<TabBar />}>
        <div className="stitch-page"><p>Loading test…</p></div>
      </AppScaffold>
    );
  }

  if (sessionQuery.isError || !session) {
    return (
      <AppScaffold footer={<TabBar />}>
        <div className="stitch-page">
          <p>Could not load this test session.</p>
          <Button onClick={() => navigate('/app/mocks')} type="button" variant="outline">Back to tests</Button>
        </div>
      </AppScaffold>
    );
  }

  const titleLabel = session.assessmentType === 'CHAPTER_TEST' ? 'Chapter test' : 'Weekly test';
  const feedback = qState?.lastFeedback;
  const locked = qState?.locked ?? false;
  const maxHints = 3;

  return (
    <AppScaffold footer={<TabBar />}>
      <div className="stitch-page stitch-assessment-play">
        <header className="stitch-assessment-play__header">
          <div>
            <span className="stitch-assessment-play__eyebrow">{titleLabel}</span>
            <h1>{session.title}</h1>
            {isDescriptiveOnly && (
              <p className="stitch-assessment-play__mode-note">
                Answer all questions on your copy, then submit once. Hints are available but cost marks.
              </p>
            )}
          </div>
          {remainingSec != null && (
            <div className={`stitch-assessment-play__timer${remainingSec <= 300 ? ' stitch-assessment-play__timer--warn' : ''}`}>
              {formatTimer(remainingSec)}
            </div>
          )}
        </header>

        <div className="stitch-assessment-play__nav">
          {questions.map((q, idx) => (
            <button
              key={q.id}
              type="button"
              className={`stitch-assessment-play__pill${idx === questionIdx ? ' is-active' : ''}${isDescriptiveOnly ? (hasDescriptiveAnswer(q.questionIndex) ? ' is-done' : '') : (questionStates[q.questionIndex]?.locked ? ' is-done' : '')}`}
              onClick={() => goToQuestion(idx)}
            >
              {idx + 1}
            </button>
          ))}
        </div>

        {current && (
          <section className="stitch-generated-question stitch-assessment-play__question">
            <div className="stitch-generated-question__meta">
              <span>Q{current.questionIndex + 1}</span>
              <span>{current.questionType === 'MCQ' ? 'MCQ' : 'Descriptive'}</span>
              {!isDescriptiveOnly && qState?.attemptNo ? <span>Attempt {qState.attemptNo}/3</span> : null}
              {isDescriptiveOnly && (
                <button
                  type="button"
                  className="stitch-assessment-hint-btn"
                  disabled={busy || hintBusy || hintsUsed >= maxHints}
                  onClick={handleRequestHint}
                  title="Each hint means this question will not earn marks"
                >
                  <Lightbulb size={14} />
                  Hint {hintsUsed > 0 ? `(${hintsUsed}/${maxHints})` : ''}
                </button>
              )}
            </div>
            <div className="stitch-generated-question__body">
              <MathText text={current.body} />
            </div>

            {isDescriptiveOnly && hintsUsed > 0 && (
              <p className="stitch-assessment-hint-penalty">
                {hintsUsed} hint{hintsUsed > 1 ? 's' : ''} used — this question will not earn marks.
              </p>
            )}

            {isDescriptiveOnly && revealedHints.length > 0 && (
              <div className="stitch-assessment-feedback stitch-assessment-feedback--hint-only">
                {revealedHints.map((hint, i) => (
                  <div key={i} className="stitch-assessment-feedback__hint">
                    <strong>Hint {i + 1}</strong>
                    <MathText text={hint} />
                  </div>
                ))}
              </div>
            )}

            {current.questionType === 'MCQ' && current.options?.length ? (
              <div className="stitch-generated-question__options">
                {current.options.map((option, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={locked || busy}
                    className={`stitch-generated-question__option choice${choiceIndex === idx ? ' is-selected' : ''}`}
                    onClick={() => {
                      setChoiceIndex(idx);
                      recordAssessmentEvent(sessionId, {
                        eventType: 'assessment.answer_changed',
                        payload: { questionIndex: current.questionIndex, to: idx },
                      }).catch(() => undefined);
                    }}
                  >
                    <span className="choice-letter">{LETTERS[idx]}</span>
                    <MathText text={option} />
                  </button>
                ))}
              </div>
            ) : (
              <AssessmentWorkUpload
                disabled={busy}
                inputIdPrefix={`assessment-${sessionId}-${current.questionIndex}`}
                onAddFiles={(files) => setWorkUploads((prev) => mergeWorkUploads(prev, files))}
                onClearFiles={() => {
                  releaseWorkUploads(workUploads);
                  setWorkUploads([]);
                }}
                onRemoveFile={(index) => {
                  setWorkUploads((prev) => {
                    const next = [...prev];
                    const [removed] = next.splice(index, 1);
                    if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
                    return next;
                  });
                }}
                onStudentWorkChange={setStudentWork}
                studentWork={studentWork}
                uploads={workUploads}
              />
            )}

            {submitStage && (
              <p className="stitch-inline-note stitch-assessment-upload__stage">{submitStage}</p>
            )}

            {!isDescriptiveOnly && feedback && (
              <div className={`stitch-assessment-feedback${feedback.isCorrect ? ' is-correct' : ' is-wrong'}`}>
                <p>
                  {feedback.isCorrect
                    ? (feedback.hintUsed && feedback.attemptNo > 1
                      ? 'Correct! Next time, try once more without hints.'
                      : 'Correct!')
                    : (feedback.locked
                      ? 'Review the solution below.'
                      : 'Not quite — review the hint below.')}
                </p>
                {feedback.hintTier && !feedback.isCorrect && (
                  <div className="stitch-assessment-feedback__hint">
                    <strong>Hint</strong>
                    <MathText text={feedback.hintTier} />
                  </div>
                )}
                {feedback.solutionReveal != null && !feedback.isCorrect && (
                  <div className="stitch-assessment-feedback__solution">
                    <strong>Solution</strong>
                    <MathText text={typeof feedback.solutionReveal === 'string' ? feedback.solutionReveal : JSON.stringify(feedback.solutionReveal)} />
                  </div>
                )}
                <StepwiseMarkingPanel marking={feedback.stepwiseMarking} />
              </div>
            )}

            {err && <p className="stitch-assessment-play__error">{err}</p>}

            {!isDescriptiveOnly && (
              <div className="stitch-assessment-play__actions">
                {!locked && (
                  <Button disabled={busy} onClick={handleSubmitMcq} type="button">
                    Submit answer
                  </Button>
                )}
                {locked && questionIdx + 1 < questions.length && (
                  <Button disabled={busy} onClick={() => goToQuestion(questionIdx + 1)} type="button" variant="outline">
                    Next question
                  </Button>
                )}
              </div>
            )}
          </section>
        )}

        <footer className="stitch-assessment-play__footer">
          <Button disabled={busy} onClick={handleFinish} type="button" variant="default">
            {busy && isDescriptiveOnly ? 'Submitting…' : 'Submit test'}
          </Button>
          <Button disabled={busy} onClick={() => navigate(`/app/mocks/generated?sessionId=${sessionId}`)} type="button" variant="ghost">
            Review paper
          </Button>
        </footer>
      </div>
    </AppScaffold>
  );
}
