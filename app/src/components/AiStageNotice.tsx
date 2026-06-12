import type { CSSProperties } from 'react';

type AiStageNoticeProps = {
  active: boolean;
  stages: string[];
  stage?: string | null;
  title?: string;
  compact?: boolean;
  className?: string;
  style?: CSSProperties;
};

export function AiStageNotice({ active, stages, stage: liveStage, title = 'AI is working', compact = false, className = '', style }: AiStageNoticeProps) {
  const stage = liveStage ?? stages[0] ?? '';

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
