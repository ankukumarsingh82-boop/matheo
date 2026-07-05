import type { WorksheetDocument } from '../../../../lib/worksheet/worksheet-document';
import {
  CBSE_GENERAL_INSTRUCTIONS,
  type WorksheetPrintMeta,
} from '../../../../lib/worksheet/worksheet-export';
import { worksheetTotalMarks } from '../../../../lib/worksheet/export-totals';

function formatClassSection(meta: WorksheetPrintMeta, doc: WorksheetDocument) {
  const classPart = meta.classLabel || doc.classLevel?.replace(/^CLASS_/i, '') || '—';
  return meta.section ? `${classPart}-${meta.section}` : classPart;
}

function formatDate(meta: WorksheetPrintMeta) {
  if (meta.examDate) {
    const parsed = new Date(`${meta.examDate}T12:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    }
  }
  return new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function PrintCbseHeader({
  doc,
  meta,
}: {
  doc: WorksheetDocument;
  meta: WorksheetPrintMeta;
}) {
  const totalMarks = worksheetTotalMarks(doc);
  const title = meta.examTitle || doc.title;

  return (
    <header className="ws-print-header ws-print-header--cbse">
      {meta.schoolName ? (
        <p className="ws-print-header__school">{meta.schoolName}</p>
      ) : null}
      {meta.academicSession ? (
        <p className="ws-print-header__session">Academic Session {meta.academicSession}</p>
      ) : null}
      <p className="ws-print-header__exam-title">{title}</p>
      <div className="ws-print-header__grid">
        <p>
          <strong>Subject:</strong> {doc.subject ?? 'Mathematics'}
        </p>
        <p>
          <strong>Class:</strong> {formatClassSection(meta, doc)}
        </p>
        <p>
          <strong>Date:</strong> {formatDate(meta)}
        </p>
        <p>
          <strong>Time:</strong> {meta.duration}
        </p>
        <p>
          <strong>Maximum Marks:</strong> {totalMarks}
        </p>
        {meta.showRollNo ? (
          <p>
            <strong>Roll No.:</strong> _______________
          </p>
        ) : null}
        {meta.showStudentName ? (
          <p>
            <strong>Name:</strong> _______________
          </p>
        ) : null}
      </div>
      <p className="ws-print-header__instructions-title">General Instructions</p>
      <ul className="ws-print-header__instructions">
        {CBSE_GENERAL_INSTRUCTIONS.map((line) => (
          <li key={line}>{line}</li>
        ))}
        {meta.teacherNotes ? <li>{meta.teacherNotes}</li> : null}
      </ul>
    </header>
  );
}
