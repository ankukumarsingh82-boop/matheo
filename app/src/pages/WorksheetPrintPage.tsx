import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { fetchClassWorksheets, type WorksheetDraft } from '../lib/queries';
import type { WorksheetDocument } from '../lib/worksheet/worksheet-document';
import {
  DEFAULT_PRINT_META,
  type WorksheetExportType,
  type WorksheetPaperPreset,
  type WorksheetPrintMeta,
} from '../lib/worksheet/worksheet-export';
import { loadPrintMeta, savePrintMeta } from '../lib/worksheet/print-meta-storage';
import { toWorksheetDocument } from '../lib/worksheet/to-worksheet-document';
import { isEmbeddedAppBrowser, requestWorksheetPrint } from '../lib/worksheet/print-window';
import PrintControls from '../components/teacher/worksheet/export/PrintControls';
import WorksheetPrintDocument from '../components/teacher/worksheet/export/WorksheetPrintDocument';
import '../styles/worksheet-print.css';
import '../styles/worksheet-ui.css';

function parseExportType(value: string | null): WorksheetExportType {
  if (value === 'answer-key' || value === 'solutions') return value;
  return 'questions';
}

function parsePreset(value: string | null): WorksheetPaperPreset {
  return value === 'cbse' ? 'cbse' : 'assignment';
}

export default function WorksheetPrintPage() {
  const { classId, worksheetId } = useParams<{ classId: string; worksheetId: string }>();
  const [searchParams] = useSearchParams();
  const [doc, setDoc] = useState<WorksheetDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportType, setExportType] = useState<WorksheetExportType>(() =>
    parseExportType(searchParams.get('type')),
  );
  const [preset, setPreset] = useState<WorksheetPaperPreset>(() => parsePreset(searchParams.get('preset')));
  const [meta, setMeta] = useState<WorksheetPrintMeta>(DEFAULT_PRINT_META);

  useEffect(() => {
    setExportType(parseExportType(searchParams.get('type')));
    setPreset(parsePreset(searchParams.get('preset')));
  }, [searchParams]);

  useEffect(() => {
    if (!worksheetId) return;
    setMeta(loadPrintMeta(worksheetId));
  }, [worksheetId]);

  useEffect(() => {
    if (!worksheetId) return;
    savePrintMeta(worksheetId, meta);
  }, [worksheetId, meta]);

  const load = useCallback(async () => {
    if (!classId || !worksheetId) return;
    setLoading(true);
    setError(null);
    try {
      const worksheets = await fetchClassWorksheets(classId);
      const worksheet = worksheets.find((item: WorksheetDraft) => item.id === worksheetId);
      if (!worksheet) throw new Error('Worksheet not found');
      setDoc(toWorksheetDocument(worksheet));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load worksheet');
    } finally {
      setLoading(false);
    }
  }, [classId, worksheetId]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateMeta = (patch: Partial<WorksheetPrintMeta>) => {
    setMeta((current: WorksheetPrintMeta) => ({ ...current, ...patch }));
  };

  if (loading) {
    return (
      <div className="ws-print-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}>
        Loading worksheet…
      </div>
    );
  }

  if (!doc || error || !classId || !worksheetId) {
    return (
      <div className="ws-print-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#dc2626' }}>
        {error ?? 'Worksheet not found'}
      </div>
    );
  }

  return (
    <div className="ws-print-page">
      {isEmbeddedAppBrowser() ? (
        <div className="no-print ws-print-embedded-warning">
          Open this app in Chrome or Safari to print. Printing inside Cursor can crash the editor.
        </div>
      ) : null}
      <PrintControls
        classId={classId}
        exportType={exportType}
        meta={meta}
        onExportTypeChange={setExportType}
        onMetaChange={updateMeta}
        onPresetChange={setPreset}
        onPrint={requestWorksheetPrint}
        preset={preset}
        worksheetId={worksheetId}
      />

      <div className="ws-print-frame">
        <div className="worksheet-print-document">
          <WorksheetPrintDocument doc={doc} exportType={exportType} meta={meta} preset={preset} />
        </div>
      </div>
    </div>
  );
}
