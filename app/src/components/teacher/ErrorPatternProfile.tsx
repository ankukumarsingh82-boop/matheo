import { AlertTriangle } from 'lucide-react';
import type { TeacherStudentAnalytics } from '../../lib/queries';

export default function ErrorPatternProfile({ patterns }: { patterns: TeacherStudentAnalytics['errorPatternProfile'] }) {
  if (!patterns.length) return <div className="teacher-empty">No active recurring error patterns.</div>;
  return (
    <div className="teacher-grid">
      {patterns.map((pattern) => (
        <div className="teacher-card" key={`${pattern.concept.id}-${pattern.errorCode}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="teacher-brand-mark"><AlertTriangle size={17} /></span>
            <div>
              <h2>{pattern.errorCode}</h2>
              <div className="teacher-muted">{pattern.concept.name}</div>
            </div>
          </div>
          <div className="teacher-stats">
            <div className="teacher-stat"><strong>{pattern.frequency}</strong><span>Total</span></div>
            <div className="teacher-stat"><strong>{pattern.recentFrequency}</strong><span>Recent</span></div>
            <div className="teacher-stat"><strong>{pattern.severity}</strong><span>Severity</span></div>
          </div>
          {pattern.llmSummary ? <p className="teacher-muted">{pattern.llmSummary}</p> : null}
        </div>
      ))}
    </div>
  );
}
