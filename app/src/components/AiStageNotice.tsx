import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

type AiStageNoticeProps = {
  active: boolean;
  stages: string[];
  title?: string;
  compact?: boolean;
  className?: string;
  style?: CSSProperties;
};

export function useAiStage(active: boolean, stages: string[], intervalMs = 2200) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!active) {
      setIndex(0);
      return;
    }

    setIndex(0);
    const timer = window.setInterval(() => {
      setIndex((current) => Math.min(current + 1, Math.max(stages.length - 1, 0)));
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [active, intervalMs, stages]);

  return stages[index] ?? stages[0] ?? '';
}

export function AiStageNotice({ active, stages, title = 'AI is working', compact = false, className = '', style }: AiStageNoticeProps) {
  const stage = useAiStage(active, stages);

  if (!active || !stage) return null;

  return (
    <div className={`ai-stage-notice${compact ? ' ai-stage-notice--compact' : ''}${className ? ` ${className}` : ''}`} style={style}>
      <span className="ai-stage-notice__pulse" aria-hidden="true" />
      <div className="ai-stage-notice__copy" role="status" aria-live="polite">
        <span>{title}</span>
        <strong>{stage}</strong>
      </div>
    </div>
  );
}
