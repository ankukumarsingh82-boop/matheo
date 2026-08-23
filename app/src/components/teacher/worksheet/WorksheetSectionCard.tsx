import { ChevronDown, ChevronUp, Minus, Plus, Trash2 } from 'lucide-react';
import type { QuickWorksheetSection } from '../../../lib/worksheet/section-presets';

export default function WorksheetSectionCard({
  section,
  color,
  collapsed,
  onUpdate,
  onDelete,
  onCollapse,
  countLocked = false,
  hideDelete = false,
}: {
  section: QuickWorksheetSection;
  color: string;
  collapsed: boolean;
  onUpdate: (patch: Partial<QuickWorksheetSection>) => void;
  onDelete: () => void;
  onCollapse: () => void;
  countLocked?: boolean;
  hideDelete?: boolean;
}) {
  const total = section.questionCount * section.marksPerQuestion;

  return (
    <article className="teacher-quick-section-card" style={{ borderColor: color }}>
      <header className="teacher-quick-section-card__head" style={{ backgroundColor: `${color}14` }}>
        <div>
          <span className="teacher-quick-section-card__dot" style={{ backgroundColor: color }} />
          <strong>{section.label}</strong>
        </div>
        <div className="teacher-action-group">
          <button className="teacher-action-chip" onClick={onCollapse} type="button">
            {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
          {hideDelete ? null : (
          <button className="teacher-action-chip" onClick={onDelete} type="button">
            <Trash2 size={14} />
          </button>
          )}
        </div>
      </header>
      {!collapsed ? (
        <div className="teacher-quick-section-card__body">
          <div className="teacher-quick-counter">
            <span>Ques</span>
            <div className="teacher-quick-counter__controls">
            {countLocked ? (
              <strong>{section.questionCount}</strong>
            ) : (
              <>
              <button onClick={() => onUpdate({ questionCount: Math.max(1, section.questionCount - 1) })} type="button"><Minus size={14} /></button>
              <strong>{section.questionCount}</strong>
              <button onClick={() => onUpdate({ questionCount: section.questionCount + 1 })} type="button"><Plus size={14} /></button>
              </>
            )}
            </div>
          </div>
          <div className="teacher-quick-counter">
            <span>Marks/ques</span>
            <div className="teacher-quick-counter__controls">
              <button onClick={() => onUpdate({ marksPerQuestion: Math.max(0.5, section.marksPerQuestion - 0.5) })} type="button"><Minus size={14} /></button>
              <strong>{section.marksPerQuestion}</strong>
              <button onClick={() => onUpdate({ marksPerQuestion: section.marksPerQuestion + 0.5 })} type="button"><Plus size={14} /></button>
            </div>
          </div>
          <div className="teacher-quick-section-card__total">
            <span>Total</span>
            <strong>{total}</strong>
          </div>
        </div>
      ) : null}
    </article>
  );
}
