import type { WorksheetDocument } from '../../../../lib/worksheet/worksheet-document';
import type {
  WorksheetExportType,
  WorksheetPaperPreset,
  WorksheetPrintMeta,
} from '../../../../lib/worksheet/worksheet-export';
import PrintAssignmentHeader from './PrintAssignmentHeader';
import PrintAnswerKey from './PrintAnswerKey';
import PrintCbseHeader from './PrintCbseHeader';
import PrintQuestionPaper from './PrintQuestionPaper';
import PrintSolutions from './PrintSolutions';

export default function WorksheetPrintDocument({
  doc,
  exportType,
  preset,
  meta,
}: {
  doc: WorksheetDocument;
  exportType: WorksheetExportType;
  preset: WorksheetPaperPreset;
  meta: WorksheetPrintMeta;
}) {
  if (exportType === 'answer-key') {
    return <PrintAnswerKey doc={doc} preset={preset} />;
  }

  if (exportType === 'solutions') {
    return <PrintSolutions doc={doc} preset={preset} />;
  }

  return (
    <>
      {preset === 'cbse' ? (
        <PrintCbseHeader doc={doc} meta={meta} />
      ) : (
        <PrintAssignmentHeader doc={doc} meta={meta} />
      )}

      {doc.instructions ? (
        <div className="ws-print-instructions">
          <strong>Instructions</strong>
          <p style={{ margin: '0.25rem 0 0' }}>{doc.instructions}</p>
        </div>
      ) : null}

      <PrintQuestionPaper meta={meta} preset={preset} sections={doc.sections} />
    </>
  );
}
