import type { ReactNode } from 'react';

export default function WorksheetWizardShell({
  step,
  classLevel,
  subject,
  level,
  onBack,
  children,
  footer,
}: {
  step: 1 | 2;
  classLevel?: string;
  subject?: string;
  level?: string;
  onBack: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="teacher-panel teacher-stack teacher-quick-wizard">
      <div className="teacher-quick-wizard__head">
        <button className="teacher-button secondary" onClick={onBack} type="button">
          ← Back to worksheets
        </button>
        <div className="teacher-quick-wizard__steps" aria-label="Wizard steps">
          <span className={step === 1 ? 'active' : step > 1 ? 'done' : ''}>1. Topics</span>
          <span className="teacher-quick-wizard__divider" />
          <span className={step === 2 ? 'active' : ''}>2. Sections</span>
        </div>
        <div className="teacher-meta">
          {classLevel ? <span className="teacher-chip subtle">Class {classLevel}</span> : null}
          {subject ? <span className="teacher-chip subtle">{subject === 'Mathematics' ? 'Maths' : subject}</span> : null}
          {step === 2 && level ? (
            <span className="teacher-chip subtle">{level.charAt(0).toUpperCase() + level.slice(1)}</span>
          ) : null}
        </div>
      </div>
      <div className="teacher-quick-wizard__body">{children}</div>
      {footer ? <div className="teacher-quick-wizard__footer">{footer}</div> : null}
    </section>
  );
}
