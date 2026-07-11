import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { RecommendedAction } from '../../../lib/queries';

export default function RecommendedActions({ actions }: { actions: RecommendedAction[] }) {
  if (!actions.length) {
    return (
      <div className="teacher-empty">
        No immediate actions — student is on track.
      </div>
    );
  }

  return (
    <div className="teacher-analytics-actions teacher-stack">
      {actions.map((action) => (
        <article className="teacher-analytics-action-card" key={`${action.priority}-${action.label}`}>
          <div className="teacher-stack" style={{ gap: 4 }}>
            <strong>{action.label}</strong>
            <span className="teacher-muted">{action.reason}</span>
          </div>
          {action.href ? (
            <Link className="teacher-action-chip" to={action.href}>
              Open
              <ArrowRight size={14} />
            </Link>
          ) : null}
        </article>
      ))}
    </div>
  );
}
