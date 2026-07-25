import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export type GradingProgressState = {
  node: string;
  label: string;
  markedCount?: number;
  totalCount?: number;
  startedAt: string;
};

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

const STAGE_ORDER = ['queue', 'receive', 'ocr', 'split', 'map', 'mark', 'report'];

function stageIndexFromProgress(
  gradingProgress: GradingProgressState | null | undefined,
  gradingStatus: string | null | undefined,
  stageCount: number,
): number {
  if (gradingStatus === 'COMPLETED') return stageCount - 1;

  if (gradingProgress?.node) {
    const index = STAGE_ORDER.indexOf(gradingProgress.node);
    if (index >= 0) {
      // On failure, highlight the stage that was running — do not jump to report.
      if (gradingStatus === 'FAILED') return Math.min(stageCount - 1, index);
      return Math.min(stageCount - 2, index);
    }
  }

  if (gradingStatus === 'FAILED') return stageCount - 1;
  if (gradingStatus === 'PROCESSING') return 2;
  if (gradingStatus === 'QUEUED') return 0;
  return 0;
}

type StudentGradingProgressModalProps = {
  open: boolean;
  gradingStatus?: string | null;
  gradingProgress?: GradingProgressState | null;
  released?: boolean;
  questionCount?: number | null;
  gradingError?: string | null;
  onContinueInBackground?: () => void;
  onViewReflection?: () => void;
};

export function StudentGradingProgressModal({
  open,
  gradingStatus,
  gradingProgress,
  released = false,
  questionCount = null,
  gradingError,
  onContinueInBackground,
  onViewReflection,
}: StudentGradingProgressModalProps) {
  const stages = useMemo(() => buildGradingStages(questionCount), [questionCount]);
  const [localStartedAt, setLocalStartedAt] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!open) return undefined;
    if (!gradingProgress?.startedAt && localStartedAt === null) {
      setLocalStartedAt(Date.now());
    }
    const timer = window.setInterval(() => setTick((value) => value + 1), 800);
    return () => window.clearInterval(timer);
  }, [gradingProgress?.startedAt, localStartedAt, open]);

  useEffect(() => {
    if (!open) {
      setLocalStartedAt(null);
    }
  }, [open]);

  const startedAtMs = gradingProgress?.startedAt
    ? Date.parse(gradingProgress.startedAt)
    : localStartedAt;
  const elapsedMs = startedAtMs ? Date.now() - startedAtMs : 0;
  void tick;

  const activeIndex = stageIndexFromProgress(gradingProgress, gradingStatus, stages.length);
  const failed = gradingStatus === 'FAILED';
  const done = gradingStatus === 'COMPLETED';
  const stuckInQueue = gradingStatus === 'QUEUED' && elapsedMs > 45_000;
  const activeLabel = gradingProgress?.label ?? stages[activeIndex]?.label ?? 'Starting…';
  const progressPercent = done
    ? 100
    : Math.min(
        95,
        Math.round(
          ((activeIndex + (gradingProgress?.markedCount && gradingProgress.totalCount
            ? gradingProgress.markedCount / gradingProgress.totalCount
            : 0.35)) /
            stages.length) *
            100,
        ),
      );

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
                : done
                  ? 'Grading complete'
                  : 'AI is grading your work'}
            </h2>
            <p className="student-grading-modal__subtitle">
              {failed
                ? gradingError ?? 'Your submission was saved. Please contact your teacher or try again.'
                : done && released
                  ? 'Your learning reflection is ready — see how you grew and what to try next.'
                  : done
                    ? 'Grading is done. Your teacher will release your graded copy and learning reflection after review.'
                    : activeLabel}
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
            const label =
              stage.id === 'mark' && gradingProgress?.totalCount
                ? gradingProgress.markedCount
                  ? `AI marking question ${gradingProgress.markedCount} of ${gradingProgress.totalCount}…`
                  : `AI marking ${gradingProgress.totalCount} question${gradingProgress.totalCount === 1 ? '' : 's'}…`
                : stage.label;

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
                <span>{active && gradingProgress?.label ? activeLabel : label}</span>
              </li>
            );
          })}
        </ol>

        {!failed && !done ? (
          <p className="student-grading-modal__hint">
            {stuckInQueue
              ? 'Grading is taking longer than usual to start. Your work is saved — we are still trying to connect to the grading service.'
              : gradingProgress?.node === 'mark'
                ? 'Marking each question with AI. This step usually takes the longest.'
                : 'This usually takes a few minutes. You can continue in the background and check back anytime.'}
          </p>
        ) : null}

        {done && onViewReflection ? (
          <div className="student-grading-modal__actions">
            <Button onClick={onViewReflection} type="button">
              View Learning Reflection
            </Button>
            {onContinueInBackground ? (
              <Button onClick={onContinueInBackground} type="button" variant="outline">
                Stay on this page
              </Button>
            ) : null}
          </div>
        ) : null}

        {done && !released && onContinueInBackground ? (
          <div className="student-grading-modal__actions">
            <Button onClick={onContinueInBackground} type="button" variant="outline">
              Stay on this page
            </Button>
          </div>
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
