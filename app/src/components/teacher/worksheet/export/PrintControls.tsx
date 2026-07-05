import { Link } from 'react-router-dom';
import type {
  WorksheetExportType,
  WorksheetPaperPreset,
  WorksheetPrintMeta,
} from '../../../../lib/worksheet/worksheet-export';

const EXPORT_LABELS: Record<WorksheetExportType, string> = {
  questions: 'Question paper',
  'answer-key': 'Answer key',
  solutions: 'Solutions',
};

type PrintControlsProps = {
  classId: string;
  worksheetId: string;
  exportType: WorksheetExportType;
  preset: WorksheetPaperPreset;
  meta: WorksheetPrintMeta;
  onExportTypeChange: (type: WorksheetExportType) => void;
  onPresetChange: (preset: WorksheetPaperPreset) => void;
  onMetaChange: (patch: Partial<WorksheetPrintMeta>) => void;
  onPrint: () => void;
};

export default function PrintControls({
  classId,
  exportType,
  preset,
  meta,
  onExportTypeChange,
  onPresetChange,
  onMetaChange,
  onPrint,
}: PrintControlsProps) {
  return (
    <div className="no-print ws-print-controls">
      <div className="ws-print-controls__inner">
        <div className="ws-print-controls__row">
          <Link
            className="ws-action-bar__preview"
            to={`/app/teacher/worksheets?classId=${classId}`}
          >
            ← Back to worksheets
          </Link>
          <button className="ws-btn ws-btn--primary" onClick={onPrint} type="button">
            Print {EXPORT_LABELS[exportType]}
          </button>
        </div>

        <div className="ws-print-controls__grid">
          <label>
            <span>Paper type</span>
            <select value={preset} onChange={(event) => onPresetChange(event.target.value as WorksheetPaperPreset)}>
              <option value="assignment">Assignment / practice</option>
              <option value="cbse">CBSE question paper</option>
            </select>
          </label>

          <label>
            <span>Export document</span>
            <select
              value={exportType}
              onChange={(event) => onExportTypeChange(event.target.value as WorksheetExportType)}
            >
              <option value="questions">Question paper (students)</option>
              <option value="answer-key">Answer key (teacher)</option>
              <option value="solutions">Solutions (teacher)</option>
            </select>
          </label>
        </div>

        <div className="ws-print-controls__panel ws-print-setup-grid">
          <label>
            <span>School name</span>
            <input
              placeholder="School name"
              type="text"
              value={meta.schoolName}
              onChange={(event) => onMetaChange({ schoolName: event.target.value })}
            />
          </label>
          <label>
            <span>Class</span>
            <input
              type="text"
              value={meta.classLabel}
              onChange={(event) => onMetaChange({ classLabel: event.target.value })}
            />
          </label>
          <label>
            <span>Section</span>
            <input
              type="text"
              value={meta.section}
              onChange={(event) => onMetaChange({ section: event.target.value })}
            />
          </label>
          <label>
            <span>Date</span>
            <input
              type="date"
              value={meta.examDate}
              onChange={(event) => onMetaChange({ examDate: event.target.value })}
            />
          </label>
          {preset === 'cbse' ? (
            <>
              <label style={{ gridColumn: '1 / -1' }}>
                <span>Exam title</span>
                <input
                  type="text"
                  value={meta.examTitle}
                  onChange={(event) => onMetaChange({ examTitle: event.target.value })}
                />
              </label>
              <label>
                <span>Academic session</span>
                <input
                  type="text"
                  value={meta.academicSession}
                  onChange={(event) => onMetaChange({ academicSession: event.target.value })}
                />
              </label>
              <label>
                <span>Duration</span>
                <input
                  type="text"
                  value={meta.duration}
                  onChange={(event) => onMetaChange({ duration: event.target.value })}
                />
              </label>
            </>
          ) : (
            <label style={{ gridColumn: '1 / -1' }}>
              <span>Assignment title</span>
              <input
                type="text"
                value={meta.examTitle}
                onChange={(event) => onMetaChange({ examTitle: event.target.value })}
              />
            </label>
          )}
          <label style={{ gridColumn: '1 / -1' }}>
            <span>Notes for students</span>
            <textarea
              className="ws-print-setup-notes"
              rows={2}
              value={meta.teacherNotes}
              onChange={(event) => onMetaChange({ teacherNotes: event.target.value })}
            />
          </label>
          {exportType === 'questions' && preset === 'assignment' ? (
            <label className="ws-print-setup-checks" style={{ gridColumn: '1 / -1' }}>
              <input
                checked={meta.showMarks}
                type="checkbox"
                onChange={(event) => onMetaChange({ showMarks: event.target.checked })}
              />
              Show marks on questions
            </label>
          ) : null}
        </div>

        <p className="ws-print-controls__hint">
          {exportType === 'questions'
            ? 'Student-facing document — no answers included. Students write in their own notebook or answer sheet.'
            : exportType === 'answer-key'
              ? 'Compact answer key for grading. Keep separate from the question paper.'
              : 'Full worked solutions for teacher use only.'}
        </p>
      </div>
    </div>
  );
}
