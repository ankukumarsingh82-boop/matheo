import { AlertTriangle } from 'lucide-react';
import type { TeacherStudentAnalytics } from '../../lib/queries';

export default function ErrorPatternProfile({ patterns }: { patterns: TeacherStudentAnalytics['errorPatternProfile'] }) {
  if (!patterns.length) return <div className="teacher-empty">No active recurring error patterns.</div>;
  return (
    <div className="teacher-stack">
      {patterns.map((pattern) => (
        <div className="teacher-feed-card" key={`${pattern.concept.id}-${pattern.errorCode}`}>
          <div className="teacher-feed-card__head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <span className="teacher-feed-item__icon warning"><AlertTriangle size={16} /></span>
              <div style={{ minWidth: 0 }}>
                <strong>{pattern.errorCode}</strong>
                <div className="teacher-muted">{pattern.concept.name}</div>
              </div>
            </div>
            <span className={`teacher-status-pill ${pattern.severity === 'high' ? 'warning' : pattern.severity === 'medium' ? 'muted' : 'success'}`}>
              {pattern.severity}
            </span>
          </div>
          <div className="teacher-inline-stats">
            <div className="teacher-inline-stat"><strong>{pattern.frequency}</strong><span>Total</span></div>
            <div className="teacher-inline-stat"><strong>{pattern.recentFrequency}</strong><span>Recent</span></div>
            <div className="teacher-inline-stat"><strong>{pattern.concept.code}</strong><span>Concept</span></div>
          </div>
          {pattern.llmSummary ? <p className="teacher-feed-card__body">{pattern.llmSummary}</p> : null}
        </div>
      ))}
    </div>
  );
}
