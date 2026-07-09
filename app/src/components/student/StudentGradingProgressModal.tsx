import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

type GradingStage = {
  id: string;
  label: string;
};

function buildGradingStages(questionCount: number | null): GradingStage[] {
  const count = questionCount && questionCount > 0 ? questionCount : null;
  return [
    { id: 'queue', label: 'Submission received — joining the grading queue…' },
    { id: 'receive', label: 'Upload received — starting grading…' },
    { id: 'ocr', label: 'Reading your answer sheet (OCR)…' },
    { id: 'split', label: 'Splitting your answers by question…' },
    { id: 'map', label: 'Matching your work to each question…' },
    {
      id: 'mark',
      label: count
        ? `AI marking ${count} question${count === 1 ? '' : 's'}…`
        : 'AI marking your answers…',
    },
    { id: 'report', label: 'Preparing your graded report…' },
  ];
}

function stageIndexForStatus(
  gradingStatus: string | null | undefined,
  elapsedMs: number,
  stageCount: number,
): number {
  if (gradingStatus === 'FAILED') return stageCount - 1;
  if (gradingStatus === 'COMPLETED') return stageCount - 1;

  const checkpoints = [2500, 7000, 14000, 22000, 30000, 38000];
  let index = 0;
  for (let i = 0; i < checkpoints.length; i += 1) {
    if (elapsedMs >= checkpoints[i]) index = i + 1;
  }

  if (gradingStatus === 'PROCESSING') {
    index = Math.max(index, 2);
  }

  return Math.min(stageCount - 2, index);
}

type StudentGradingProgressModalProps = {
  open: boolean;
  gradingStatus?: string | null;
  released?: boolean;
  questionCount?: number | null;
  gradingError?: string | null;
  onContinueInBackground?: () => void;
};

export function StudentGradingProgressModal({
  open,
  gradingStatus,
  released = false,
  questionCount = null,
  gradingError,
  onContinueInBackground,
}: StudentGradingProgressModalProps) {
  const stages = useMemo(() => buildGradingStages(questionCount), [questionCount]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!open) {
      setStartedAt(null);
      return undefined;
    }
    if (startedAt === null) setStartedAt(Date.now());
    const timer = window.setInterval(() => setTick((value) => value + 1), 800);
    return () => window.clearInterval(timer);
  }, [open, startedAt]);

  const elapsedMs = startedAt ? Date.now() - startedAt : 0;
  void tick;

  const activeIndex = stageIndexForStatus(gradingStatus, elapsedMs, stages.length);
  const failed = gradingStatus === 'FAILED';
  const done = gradingStatus === 'COMPLETED';
  const stuckInQueue = gradingStatus === 'QUEUED' && elapsedMs > 45_000;
  const progressPercent = Math.min(100, Math.round(((activeIndex + (done ? 1 : 0.35)) / stages.length) * 100));

  if (!open) return null;

  return (
    <div className="student-grading-modal" role="dialog" aria-modal="true" aria-labelledby="student-grading-modal-title">
      <div className="student-grading-modal__panel">
        <div className="student-grading-modal__hero">
          <span className="student-grading-modal__pulse" aria-hidden="true" />
          <div>
            <p className="student-grading-modal__eyebrow">Live grading</p>
            <h2 id="student-grading-modal-title">
              {failed
                ? 'Grading could not finish'
                : done && released
                  ? 'Your graded report is ready'
                  : done
                    ? 'Grading complete'
                    : 'AI is grading your work'}
            </h2>
            <p className="student-grading-modal__subtitle">
              {failed
                ? gradingError ?? 'Your submission was saved. Please contact your teacher or try again.'
                : done && released
                  ? 'Opening your results…'
                  : done
                    ? 'Your teacher will release the full report soon.'
                    : stages[activeIndex]?.label ?? 'Starting…'}
            </p>
          </div>
        </div>

        <div className="student-grading-modal__progress" aria-hidden="true">
          <span className="student-grading-modal__progress-bar" style={{ width: `${progressPercent}%` }} />
        </div>

        <ol className="student-grading-modal__steps">
          {stages.map((stage, index) => {
            const completed = failed ? index < activeIndex : done ? true : index < activeIndex;
            const active = !failed && !done && index === activeIndex;
            const pending = !completed && !active;

            return (
              <li
                className={[
                  'student-grading-modal__step',
                  completed ? 'student-grading-modal__step--done' : '',
                  active ? 'student-grading-modal__step--active' : '',
                  pending ? 'student-grading-modal__step--pending' : '',
                  failed && index === activeIndex ? 'student-grading-modal__step--failed' : '',
                ].filter(Boolean).join(' ')}
                key={stage.id}
              >
                <span className="student-grading-modal__step-icon" aria-hidden="true">
                  {completed ? <Check size={14} /> : active ? <Loader2 className="student-grading-modal__spin" size={14} /> : <span />}
                </span>
                <span>{stage.label}</span>
              </li>
            );
          })}
        </ol>

        {!failed && !done ? (
          <p className="student-grading-modal__hint">
            {stuckInQueue
              ? 'Grading is taking longer than usual to start. Your work is saved — we are still trying to connect to the grading service.'
              : 'This usually takes about a minute. Please keep this page open while we grade your work.'}
          </p>
        ) : null}

        {!failed && !done && onContinueInBackground ? (
          <div className="student-grading-modal__actions">
            <Button onClick={onContinueInBackground} type="button" variant="outline">
              Continue in background
            </Button>
          </div>
        ) : null}

        {failed && onContinueInBackground ? (
          <div className="student-grading-modal__actions">
            <Button onClick={onContinueInBackground} type="button" variant="outline">
              Close
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
