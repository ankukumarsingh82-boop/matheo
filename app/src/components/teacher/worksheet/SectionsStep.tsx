import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { QuickWorksheetSection } from '../../../lib/worksheet/section-presets';
import {
  DEFAULT_QUICK_SECTIONS,
  SECTION_TYPE_OPTIONS,
  nextSectionLabel,
  sectionColor,
} from '../../../lib/worksheet/section-presets';
import { fetchNewIngestTypeCounts } from '../../../lib/queries';
import { emptyNewIngestTypeCounts } from '../../../lib/worksheet/local-dump';
import type { QuickChapterSelection } from './TopicsStep';
import WorksheetSectionCard from './WorksheetSectionCard';
import WorksheetSummaryBar from './WorksheetSummaryBar';

export default function SectionsStep({
  sections,
  onSectionsChange,
  onGenerate,
  generating,
  error,
  dumpAllNewIngest,
  classId,
  classLevel,
  subject,
  chapterSelections,
}: {
  sections: QuickWorksheetSection[];
  onSectionsChange: (sections: QuickWorksheetSection[]) => void;
  onGenerate: () => void;
  generating?: boolean;
  error?: string | null;
  dumpAllNewIngest?: boolean;
  classId?: string;
  classLevel?: string;
  subject?: string;
  chapterSelections?: QuickChapterSelection[];
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const dumpCounts = useQuery({
    queryKey: [
      'kb-new-ingest-type-counts',
      classId,
      classLevel,
      subject,
      (chapterSelections ?? [])
        .map((chapter) => chapter.canonicalChapterId ?? `${chapter.documentId}:${chapter.chapterNumber}`)
        .join(','),
    ],
    queryFn: () => {
      const canonicalChapterIds = (chapterSelections ?? [])
        .map((chapter) => chapter.canonicalChapterId?.trim())
        .filter((id): id is string => Boolean(id));
      const fallback = chapterSelections?.[0];
      return fetchNewIngestTypeCounts(classId!, {
        classLevel: classLevel!,
        subject: subject!,
        ...(canonicalChapterIds.length
          ? { canonicalChapterIds: canonicalChapterIds.join(',') }
          : fallback?.documentId
            ? { documentId: fallback.documentId, chapterNumber: fallback.chapterNumber }
            : {}),
      });
    },
    enabled: Boolean(dumpAllNewIngest && classId && classLevel && subject && (chapterSelections?.length ?? 0) > 0),
    retry: false,
  });
  const counts = dumpCounts.data ?? emptyNewIngestTypeCounts();
  const noSimpleMode = Boolean(dumpAllNewIngest && dumpCounts.isSuccess && !counts.available);

  const updateSection = (id: string, patch: Partial<QuickWorksheetSection>) => {
    if (dumpAllNewIngest) return;
    onSectionsChange(sections.map((section) => (section.id === id ? { ...section, ...patch } : section)));
  };

  const removeSection = (id: string) => {
    if (dumpAllNewIngest) return;
    onSectionsChange(sections.filter((section) => section.id !== id));
  };

  const addSection = (questionType: QuickWorksheetSection['questionType']) => {
    if (dumpAllNewIngest) return;
    const id = `section-${Date.now()}`;
    onSectionsChange([
      ...sections,
      {
        id,
        label: nextSectionLabel(sections, questionType),
        questionType,
        questionCount: 5,
        marksPerQuestion: 5,
      },
    ]);
  };

  const resetPreset = () => onSectionsChange(DEFAULT_QUICK_SECTIONS.map((section) => ({ ...section })));

  return (
    <div className="teacher-stack teacher-quick-sections">
      <div>
        <div className="teacher-eyebrow">Step 2</div>
        <h2>Configure sections</h2>
        <p className="teacher-muted">
          {dumpAllNewIngest
            ? 'Show all questions is on. The counts below are ignored — Generate dumps every new-ingest question.'
            : 'Set question types and marks for each section.'}
        </p>
      </div>

      {dumpAllNewIngest ? (
        noSimpleMode ? (
          <div className="topics-dump-counts topics-dump-counts--warn">
            No Worksheet Simple Mode book for this chapter
          </div>
        ) : (
          <div className="topics-dump-counts">
            New ingest: <strong>{counts.mcq}</strong> MCQ · <strong>{counts.short}</strong> Short ·{' '}
            <strong>{counts.long}</strong> Long · <strong>{counts.caseStudy}</strong> Case Study
            {counts.total ? ` (${counts.total} total)` : ''}
          </div>
        )
      ) : null}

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
      <button className="teacher-button teacher-quick-generate" disabled={generating || !sections.length || noSimpleMode} onClick={onGenerate} type="button">
        {generating ? 'Generating worksheet...' : 'Generate worksheet'}
      </button>
    </div>
  );
}
