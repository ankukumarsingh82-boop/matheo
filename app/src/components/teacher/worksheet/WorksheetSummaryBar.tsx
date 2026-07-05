import { summarizeQuickSections, type QuickWorksheetSection } from '../../../lib/worksheet/section-presets';

export default function WorksheetSummaryBar({ sections }: { sections: QuickWorksheetSection[] }) {
  const summary = summarizeQuickSections(sections);
  return (
    <div className="teacher-quick-summary-bar">
      <span><strong>{summary.sectionCount}</strong> Sections</span>
      <span><strong>{summary.itemCount}</strong> Items</span>
      <span><strong>{summary.totalPoints}</strong> Points</span>
    </div>
  );
}
