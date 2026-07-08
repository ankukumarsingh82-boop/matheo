import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { WorksheetExportType, WorksheetPaperPreset, WorksheetPrintMeta } from '../../../../lib/worksheet/worksheet-export';

const EXPORT_LABELS: Record<WorksheetExportType, string> = {
  questions: 'question paper',
  'answer-key': 'answer key',
  solutions: 'solutions',
};

type PrintSetupModalProps = {
  open: boolean;
  exportType: WorksheetExportType;
  preset: WorksheetPaperPreset;
  initialMeta: WorksheetPrintMeta;
  worksheetTitle: string;
  subject?: string;
  onClose: () => void;
  onContinue: (meta: WorksheetPrintMeta, preset: WorksheetPaperPreset) => void;
};

export default function PrintSetupModal({
  open,
  exportType,
  preset: initialPreset,
  initialMeta,
  worksheetTitle,
  subject,
  onClose,
  onContinue,
}: PrintSetupModalProps) {
  const [meta, setMeta] = useState<WorksheetPrintMeta>(initialMeta);
  const [preset, setPreset] = useState<WorksheetPaperPreset>(initialPreset);

  useEffect(() => {
    if (!open) return;
    setMeta(initialMeta);
    setPreset(initialPreset);
  }, [open, initialMeta, initialPreset]);

  if (!open) return null;

  const patch = (next: Partial<WorksheetPrintMeta>) => setMeta((current) => ({ ...current, ...next }));
  const isQuestionPaper = exportType === 'questions';

  return createPortal(
    <div
      className="ws-print-setup-backdrop"
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
      role="presentation"
    >
      <div
        className="ws-print-setup-modal"
        onClick={(event) => event.stopPropagation()}
        aria-modal="true"
        role="dialog"
        aria-labelledby="print-setup-title"
      >
        <h2 className="ws-ai-modal__title" id="print-setup-title">
          Prepare {EXPORT_LABELS[exportType]}
        </h2>
        <p className="ws-ai-modal__hint">
          {isQuestionPaper
            ? `Details appear on the printed ${preset === 'cbse' ? 'CBSE exam' : 'assignment'} header. Students use their own notebook or answer sheet.`
            : `Optional header details for the teacher ${EXPORT_LABELS[exportType]}.`}
        </p>

        <div className="ws-print-setup-grid">
          <label>
            <span>Paper type</span>
            <select value={preset} onChange={(event) => setPreset(event.target.value as WorksheetPaperPreset)}>
              <option value="assignment">Assignment / practice</option>
              <option value="cbse">CBSE question paper</option>
            </select>
          </label>

          <label>
            <span>School name</span>
            <input
              placeholder="e.g. Delhi Public School"
              type="text"
              value={meta.schoolName}
              onChange={(event) => patch({ schoolName: event.target.value })}
            />
          </label>

          <label>
            <span>Class</span>
            <input
              placeholder="e.g. 8"
              type="text"
              value={meta.classLabel}
              onChange={(event) => patch({ classLabel: event.target.value })}
            />
          </label>

          <label>
            <span>Section</span>
            <input
              placeholder="e.g. A"
              type="text"
              value={meta.section}
              onChange={(event) => patch({ section: event.target.value })}
            />
          </label>

          {preset === 'cbse' ? (
            <>
              <label style={{ gridColumn: '1 / -1' }}>
                <span>Exam title</span>
                <input
                  placeholder="e.g. Periodic Test – 1"
                  type="text"
                  value={meta.examTitle}
                  onChange={(event) => patch({ examTitle: event.target.value })}
                />
              </label>
              <label>
                <span>Academic session</span>
                <input
                  placeholder="2025-26"
                  type="text"
                  value={meta.academicSession}
                  onChange={(event) => patch({ academicSession: event.target.value })}
                />
              </label>
              <label>
                <span>Duration</span>
                <input
                  placeholder="2½ hours"
                  type="text"
                  value={meta.duration}
                  onChange={(event) => patch({ duration: event.target.value })}
                />
              </label>
            </>
          ) : (
            <label style={{ gridColumn: '1 / -1' }}>
              <span>Assignment title</span>
              <input
                placeholder={worksheetTitle}
                type="text"
                value={meta.examTitle}
                onChange={(event) => patch({ examTitle: event.target.value })}
              />
            </label>
          )}

          <label>
            <span>Date</span>
            <input
              type="date"
              value={meta.examDate}
              onChange={(event) => patch({ examDate: event.target.value })}
            />
          </label>

          {subject ? (
            <label>
              <span>Subject</span>
              <input disabled type="text" value={subject} />
            </label>
          ) : null}

          <label style={{ gridColumn: '1 / -1' }}>
            <span>Notes for students</span>
            <textarea
              className="ws-print-setup-notes"
              placeholder="e.g. Show all working. NCERT Chapter 6 — Cubes and Cube Roots."
              rows={3}
              value={meta.teacherNotes}
              onChange={(event) => patch({ teacherNotes: event.target.value })}
            />
          </label>

          {isQuestionPaper ? (
            <div className="ws-print-setup-checks" style={{ gridColumn: '1 / -1' }}>
              {preset === 'assignment' ? (
                <label>
                  <input
                    checked={meta.showMarks}
                    type="checkbox"
                    onChange={(event) => patch({ showMarks: event.target.checked })}
                  />
                  <span>Show marks on questions</span>
                </label>
              ) : null}
              {preset === 'cbse' ? (
                <>
                  <label>
                    <input
                      checked={meta.showRollNo}
                      type="checkbox"
                      onChange={(event) => patch({ showRollNo: event.target.checked })}
                    />
                    <span>Include roll no. line</span>
                  </label>
                  <label>
                    <input
                      checked={meta.showStudentName}
                      type="checkbox"
                      onChange={(event) => patch({ showStudentName: event.target.checked })}
                    />
                    <span>Include name line</span>
                  </label>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="ws-ai-modal__actions">
          <button className="ws-btn" onClick={onClose} type="button">
            Cancel
          </button>
          <button
            className="ws-btn ws-btn--primary"
            onClick={() => onContinue(meta, preset)}
            type="button"
          >
            Continue to preview
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
