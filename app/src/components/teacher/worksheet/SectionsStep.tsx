import { useState } from 'react';
import type { QuickWorksheetSection } from '../../../lib/worksheet/section-presets';
import {
  DEFAULT_QUICK_SECTIONS,
  SECTION_TYPE_OPTIONS,
  nextSectionLabel,
  sectionColor,
} from '../../../lib/worksheet/section-presets';
import WorksheetSectionCard from './WorksheetSectionCard';
import WorksheetSummaryBar from './WorksheetSummaryBar';

export default function SectionsStep({
  sections,
  onSectionsChange,
  onGenerate,
  generating,
  error,
}: {
  sections: QuickWorksheetSection[];
  onSectionsChange: (sections: QuickWorksheetSection[]) => void;
  onGenerate: () => void;
  generating?: boolean;
  error?: string | null;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const updateSection = (id: string, patch: Partial<QuickWorksheetSection>) => {
    onSectionsChange(sections.map((section) => (section.id === id ? { ...section, ...patch } : section)));
  };

  const removeSection = (id: string) => {
    onSectionsChange(sections.filter((section) => section.id !== id));
  };

  const addSection = (questionType: QuickWorksheetSection['questionType']) => {
    const id = `section-${Date.now()}`;
    onSectionsChange([
      ...sections,
      {
        id,
        label: nextSectionLabel(sections, questionType),
        questionType,
        questionCount: 5,
        marksPerQuestion: 1,
      },
    ]);
  };

  const resetPreset = () => onSectionsChange(DEFAULT_QUICK_SECTIONS.map((section) => ({ ...section })));

  return (
    <div className="teacher-stack teacher-quick-sections">
      <div>
        <div className="teacher-eyebrow">Step 2</div>
        <h2>Configure sections</h2>
        <p className="teacher-muted">Set question types and marks for each section.</p>
      </div>

      <div className="teacher-inline-actions">
        <button className="teacher-button secondary" onClick={resetPreset} type="button">Reset preset</button>
        <details className="teacher-quick-add-section">
          <summary className="teacher-button secondary">+ Add question type</summary>
          <div className="teacher-quick-add-section__menu">
            {SECTION_TYPE_OPTIONS.map((option) => (
              <button key={option.value} onClick={() => addSection(option.value)} type="button">
                {option.label}
              </button>
            ))}
          </div>
        </details>
      </div>

      <div className="teacher-quick-section-cards">
        {sections.map((section) => (
          <WorksheetSectionCard
            color={sectionColor(section.questionType)}
            collapsed={collapsed[section.id] ?? false}
            key={section.id}
            onCollapse={() => setCollapsed((current) => ({ ...current, [section.id]: !current[section.id] }))}
            onDelete={() => removeSection(section.id)}
            onUpdate={(patch) => updateSection(section.id, patch)}
            section={section}
          />
        ))}
      </div>

      <WorksheetSummaryBar sections={sections} />
      {error ? <div className="stitch-inline-note stitch-inline-note--warning">{error}</div> : null}
      <button className="teacher-button teacher-quick-generate" disabled={generating || !sections.length} onClick={onGenerate} type="button">
        {generating ? 'Generating worksheet...' : 'Generate worksheet'}
      </button>
    </div>
  );
}
