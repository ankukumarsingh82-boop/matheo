import { DEFAULT_PRINT_META, type WorksheetPrintMeta } from './worksheet-export';

export function printMetaStorageKey(worksheetId: string) {
  return `matheo-worksheet-print-meta:${worksheetId}`;
}

export function loadPrintMeta(worksheetId: string): WorksheetPrintMeta {
  try {
    const raw = sessionStorage.getItem(printMetaStorageKey(worksheetId));
    if (!raw) return { ...DEFAULT_PRINT_META };
    const parsed = JSON.parse(raw) as Partial<WorksheetPrintMeta>;
    return { ...DEFAULT_PRINT_META, ...parsed };
  } catch {
    return { ...DEFAULT_PRINT_META };
  }
}

export function savePrintMeta(worksheetId: string, meta: WorksheetPrintMeta) {
  sessionStorage.setItem(printMetaStorageKey(worksheetId), JSON.stringify(meta));
}

export function buildPrintMetaDefaults(input: {
  classLabel?: string | null;
  worksheetTitle?: string;
}): WorksheetPrintMeta {
  return {
    ...DEFAULT_PRINT_META,
    classLabel: input.classLabel?.replace(/^CLASS_/i, '').replace(/^class_/i, '') ?? '',
    examTitle: input.worksheetTitle ?? '',
  };
}
