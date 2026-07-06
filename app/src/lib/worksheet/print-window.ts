import type { WorksheetExportType, WorksheetPaperPreset } from './worksheet-export';

export function buildWorksheetPrintPath(
  classId: string,
  worksheetId: string,
  type: WorksheetExportType,
  preset: WorksheetPaperPreset,
): string {
  return `/app/teacher/classes/${classId}/worksheets/${worksheetId}/print?type=${type}&preset=${preset}`;
}

/** Cursor Simple Browser — window.print() can crash the IDE. */
export function isEmbeddedAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  return ua.includes('electron') || ua.includes('cursor');
}

export function requestWorksheetPrint(): void {
  if (isEmbeddedAppBrowser()) {
    window.alert(
      'Open this app in Chrome or Safari (http://localhost:5173) to print. Printing inside Cursor can crash the editor.',
    );
    return;
  }
  window.print();
}
