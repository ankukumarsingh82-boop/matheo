import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { WorksheetExportType, WorksheetPaperPreset, WorksheetPrintMeta } from '../../../lib/worksheet/worksheet-export';
import { buildPrintMetaDefaults, loadPrintMeta, savePrintMeta } from '../../../lib/worksheet/print-meta-storage';
import { buildWorksheetPrintPath } from '../../../lib/worksheet/print-window';
import PrintSetupModal from './export/PrintSetupModal';

const PRESET_LABELS: Record<WorksheetPaperPreset, string> = {
  assignment: 'Assignment',
  cbse: 'CBSE exam',
};

type WorksheetActionBarProps = {
  classId: string;
  worksheetId: string;
  paperPreset: WorksheetPaperPreset;
  onPaperPresetChange: (preset: WorksheetPaperPreset) => void;
  worksheetTitle: string;
  classLabel?: string | null;
  subject?: string | null;
};

export default function WorksheetActionBar({
  classId,
  worksheetId,
  paperPreset,
  onPaperPresetChange,
  worksheetTitle,
  classLabel,
  subject,
}: WorksheetActionBarProps) {
  const navigate = useNavigate();
  const [setupOpen, setSetupOpen] = useState(false);
  const [pendingExport, setPendingExport] = useState<WorksheetExportType>('questions');

  const defaultMeta = useMemo(
    () => ({
      ...buildPrintMetaDefaults({ classLabel, worksheetTitle }),
      ...loadPrintMeta(worksheetId),
    }),
    [classLabel, worksheetId, worksheetTitle],
  );

  const startPrint = (type: WorksheetExportType) => {
    setPendingExport(type);
    setSetupOpen(true);
  };

  const continueToPreview = (meta: WorksheetPrintMeta, preset: WorksheetPaperPreset) => {
    savePrintMeta(worksheetId, meta);
    onPaperPresetChange(preset);
    setSetupOpen(false);
    navigate(buildWorksheetPrintPath(classId, worksheetId, pendingExport, preset));
  };

  return (
    <>
      <div className="ws-action-bar">
        <div className="ws-action-bar__top">
          <div>
            <p className="ws-action-bar__title">Export worksheet</p>
            <p className="ws-action-bar__hint">Question paper and answer key are always separate documents.</p>
          </div>
          <div className="ws-action-bar__preset">
            <label>
              <span>Paper type</span>
              <select
                value={paperPreset}
                onChange={(event) => onPaperPresetChange(event.target.value as WorksheetPaperPreset)}
              >
                <option value="assignment">Assignment / practice</option>
                <option value="cbse">CBSE question paper</option>
              </select>
            </label>
          </div>
        </div>

        <div className="ws-action-bar__buttons">
          <button className="ws-btn ws-btn--primary" onClick={() => startPrint('questions')} type="button">
            Print question paper
          </button>
          <button className="ws-btn" onClick={() => startPrint('answer-key')} type="button">
            Print answer key
          </button>
          <button className="ws-btn" onClick={() => startPrint('solutions')} type="button">
            Print solutions
          </button>
          <button
            className="ws-action-bar__preview"
            onClick={() => startPrint('questions')}
            type="button"
          >
            Preview &amp; customize ({PRESET_LABELS[paperPreset]}) →
          </button>
        </div>
      </div>

      <PrintSetupModal
        exportType={pendingExport}
        initialMeta={defaultMeta}
        onClose={() => setSetupOpen(false)}
        onContinue={continueToPreview}
        open={setupOpen}
        preset={paperPreset}
        subject={subject ?? undefined}
        worksheetTitle={worksheetTitle}
      />
    </>
  );
}
