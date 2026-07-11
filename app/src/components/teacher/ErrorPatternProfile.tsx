import { AlertTriangle } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import type { ErrorPatternItem } from '../../lib/queries';

export default function ErrorPatternProfile({ patterns }: { patterns: ErrorPatternItem[] }) {
  if (!patterns.length) return <div className="teacher-empty">No active recurring error patterns.</div>;
  return (
    <div className="teacher-analytics-list">
      {patterns.map((pattern) => (
        <div className="teacher-analytics-row" key={`${pattern.concept.id}-${pattern.errorCode}`}>
          <div className="teacher-analytics-row__top">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <span className="teacher-feed-item__icon warning"><AlertTriangle size={16} /></span>
              <div style={{ minWidth: 0 }}>
                <strong className="teacher-truncate">{pattern.concept.name}</strong>
                <div className="teacher-muted teacher-truncate" title={pattern.errorCode}>
                  {pattern.errorCode.replace(/_/g, ' ').toLowerCase()}
                </div>
              </div>
            </div>
            <span className={`teacher-status-pill ${pattern.severity === 'high' ? 'warning' : pattern.severity === 'medium' ? 'muted' : 'success'}`}>
              {pattern.severity}
            </span>
          </div>
          <div className="teacher-summary-grid teacher-summary-grid--compact">
            <div className="teacher-summary-card">
              <div className="teacher-summary-card__label">Total</div>
              <div className="teacher-summary-card__value">{pattern.frequency}</div>
            </div>
            <div className="teacher-summary-card">
              <div className="teacher-summary-card__label">Recent</div>
              <div className="teacher-summary-card__value">{pattern.recentFrequency}</div>
            </div>
            <div className="teacher-summary-card">
              <div className="teacher-summary-card__label">Concept</div>
              <div className="teacher-summary-card__value teacher-truncate">{pattern.concept.code}</div>
            </div>
          </div>
          <div className="teacher-progress-stack">
            <div className="teacher-progress-row">
              <span className="teacher-progress-label">Recent share</span>
              <span className="teacher-progress-value">{Math.min(100, Math.round((pattern.recentFrequency / Math.max(pattern.frequency, 1)) * 100))}%</span>
            </div>
            <Progress value={Math.min(100, Math.round((pattern.recentFrequency / Math.max(pattern.frequency, 1)) * 100))} />
          </div>
          {pattern.llmSummary ? <p className="teacher-feed-card__body teacher-wrap">{pattern.llmSummary}</p> : null}
        </div>
      ))}
    </div>
  );
}
