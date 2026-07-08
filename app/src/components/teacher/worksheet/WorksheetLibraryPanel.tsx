import type { WorksheetDraft } from '../../../lib/queries';
import { resolveWorksheetDisplayTitle } from '../../../lib/worksheet/worksheet-title';

function isPublishedWorksheet(worksheet: WorksheetDraft): boolean {
  return worksheet.publishedAssignments.some((assignment) => Boolean(assignment.publishedAt));
}

function formatWorksheetMeta(worksheet: WorksheetDraft): string {
  const parts = [
    worksheet.chapterLabel,
    worksheet.questions.length ? `${worksheet.questions.length} questions` : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

function WorksheetList({
  emptyLabel,
  onOpen,
  worksheets,
}: {
  emptyLabel: string;
  onOpen: (worksheet: WorksheetDraft) => void;
  worksheets: WorksheetDraft[];
}) {
  if (!worksheets.length) {
    return <div className="teacher-muted teacher-worksheet-empty-state">{emptyLabel}</div>;
  }

  return (
    <div className="teacher-worksheet-draft-list">
      {worksheets.map((worksheet) => (
        <article className="teacher-panel teacher-worksheet-draft-card" key={worksheet.id}>
          <div>
            <strong className="teacher-truncate">{resolveWorksheetDisplayTitle(worksheet)}</strong>
            {formatWorksheetMeta(worksheet) ? (
              <p className="teacher-muted">{formatWorksheetMeta(worksheet)}</p>
            ) : null}
          </div>
          <div className="teacher-worksheet-draft-card__footer">
            <span className="teacher-chip subtle">{worksheet.status}</span>
            <button className="teacher-button secondary" onClick={() => onOpen(worksheet)} type="button">
              Open
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

export default function WorksheetLibraryPanel({
  isLoading,
  onOpen,
  worksheets,
}: {
  isLoading: boolean;
  onOpen: (worksheet: WorksheetDraft) => void;
  worksheets: WorksheetDraft[];
}) {
  const drafts = worksheets.filter((worksheet) => !isPublishedWorksheet(worksheet));
  const published = worksheets.filter((worksheet) => isPublishedWorksheet(worksheet));

  return (
    <aside className="teacher-panel teacher-stack teacher-worksheet-drafts-panel">
      <div>
        <div className="teacher-eyebrow">Your worksheets</div>
        <h2>Drafts &amp; published</h2>
        <p className="teacher-muted">Generated and uploaded worksheets for this class.</p>
      </div>

      {isLoading ? <div className="teacher-muted">Loading worksheets…</div> : null}

      {!isLoading ? (
        <>
          <section className="teacher-stack">
            <h3 className="teacher-section-title">Draft worksheets</h3>
            <WorksheetList
              emptyLabel="No draft worksheets yet. Generate or upload one to get started."
              onOpen={onOpen}
              worksheets={drafts}
            />
          </section>

          <section className="teacher-stack">
            <h3 className="teacher-section-title">Published worksheets</h3>
            <WorksheetList
              emptyLabel="Nothing published yet. Open a draft and use Publish to class."
              onOpen={onOpen}
              worksheets={published}
            />
          </section>
        </>
      ) : null}
    </aside>
  );
}

export { isPublishedWorksheet };
