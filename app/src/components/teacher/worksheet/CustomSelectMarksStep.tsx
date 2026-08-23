import { useState } from 'react';
import type { QuickWorksheetSection } from '../../../lib/worksheet/section-presets';
import { sectionColor } from '../../../lib/worksheet/section-presets';
import WorksheetSectionCard from './WorksheetSectionCard';
import WorksheetSummaryBar from './WorksheetSummaryBar';

export default function CustomSelectMarksStep({
  sections,
  onSectionsChange,
  onCreate,
  creating,
  error,
}: {
  sections: QuickWorksheetSection[];
  onSectionsChange: (sections: QuickWorksheetSection[]) => void;
  onCreate: () => void;
  creating?: boolean;
  error?: string | null;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  return (
    <div className="teacher-stack teacher-quick-sections">
      <div>
        <div className="teacher-eyebrow">Marks</div>
        <h2>Set marks for selected questions</h2>
        <p className="teacher-muted">
          Counts come from the questions you picked. Adjust marks per type, then create the worksheet.
        </p>
      </div>

      <div className="teacher-quick-section-cards">
        {sections.map((section) => (
          <WorksheetSectionCard
            color={sectionColor(section.questionType)}
            collapsed={collapsed[section.id] ?? false}
            countLocked
            hideDelete
            key={section.id}
            onCollapse={() => setCollapsed((current) => ({ ...current, [section.id]: !current[section.id] }))}
            onDelete={() => undefined}
            onUpdate={(patch) =>
              onSectionsChange(sections.map((item) => (item.id === section.id ? { ...item, ...patch } : item)))
            }
            section={section}
          />
        ))}
      </div>

      <WorksheetSummaryBar sections={sections} />
      {error ? <div className="stitch-inline-note stitch-inline-note--warning">{error}</div> : null}
      <button
        className="teacher-button teacher-quick-generate"
        disabled={creating || !sections.length}
        onClick={onCreate}
        type="button"
      >
        {creating ? 'Creating worksheet…' : 'Create worksheet'}
      </button>
    </div>
  );
}
