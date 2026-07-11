import type { ReactNode } from 'react';

export default function AnalyticsSection({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="teacher-panel teacher-analytics-section teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>{title}</h2>
          {description ? <p className="teacher-muted">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
