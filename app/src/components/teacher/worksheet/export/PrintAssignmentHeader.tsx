import type { WorksheetDocument } from '../../../../lib/worksheet/worksheet-document';
import type { WorksheetPrintMeta } from '../../../../lib/worksheet/worksheet-export';
import { worksheetTotalMarks } from '../../../../lib/worksheet/export-totals';

function formatClassSection(meta: WorksheetPrintMeta, doc: WorksheetDocument) {
  const classPart = meta.classLabel || doc.classLevel?.replace(/^CLASS_/i, '') || null;
  if (!classPart) return null;
  return meta.section ? `Class ${classPart}-${meta.section}` : `Class ${classPart}`;
}

function formatDate(meta: WorksheetPrintMeta) {
  if (!meta.examDate) return null;
  const parsed = new Date(`${meta.examDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return meta.examDate;
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function PrintAssignmentHeader({
  doc,
  meta,
}: {
  doc: WorksheetDocument;
  meta: WorksheetPrintMeta;
}) {
  const totalMarks = worksheetTotalMarks(doc);
  const title = meta.examTitle || doc.title;
  const classSection = formatClassSection(meta, doc);
  const dateStr = formatDate(meta);

  return (
    <header className="ws-print-header">
      {meta.schoolName ? <p className="ws-print-header__school">{meta.schoolName}</p> : null}
      <h1>{title}</h1>
      <div className="ws-print-header__meta">
        {classSection ? <span>{classSection}</span> : null}
        {doc.subject ? <span>Subject: {doc.subject}</span> : null}
        {dateStr ? <span>Date: {dateStr}</span> : null}
        {meta.showMarks ? <span>Total marks: {totalMarks}</span> : null}
      </div>
      {meta.teacherNotes ? (
        <p className="ws-print-header__notes">
          <strong>Note:</strong> {meta.teacherNotes}
        </p>
      ) : null}
    </header>
  );
}
