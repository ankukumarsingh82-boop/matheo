export type WorksheetDiagramSlot = {
  label?: string | null;
  diagramText?: string;
  diagramSvg?: string | null;
  diagramImageUrl?: string | null;
  diagramVerifyStatus?: 'matched' | 'failed' | 'skipped' | null;
  assetId?: string | null;
  lowConfidence?: boolean;
  imageBase64?: string | null;
  mimeType?: string | null;
};

function trimId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function urlsFromDiagrams(diagrams: Array<Record<string, unknown>>): string[] {
  return diagrams
    .map((diagram) => (typeof diagram.diagramImageUrl === 'string' ? diagram.diagramImageUrl : ''))
    .map((url) => url.trim())
    .filter(Boolean);
}

/** First-wins: same assetId, then same image URL. Slots with no identity are kept. */
export function uniqueWorksheetDiagrams<T extends WorksheetDiagramSlot>(diagrams: T[]): T[] {
  const seenAssetIds = new Set<string>();
  const seenUrls = new Set<string>();
  const out: T[] = [];
  for (const diagram of diagrams) {
    const assetId = trimId(diagram.assetId);
    const url = trimId(diagram.diagramImageUrl);
    if (assetId && seenAssetIds.has(assetId)) continue;
    if (url && seenUrls.has(url)) continue;
    if (assetId) seenAssetIds.add(assetId);
    if (url) seenUrls.add(url);
    out.push(diagram);
  }
  return out;
}

export function questionAlreadyHasDiagram(
  diagrams: Array<Record<string, unknown>>,
  diagramImageUrls: string[],
  identity: { assetId?: string; imageUrl?: string },
): boolean {
  const assetId = trimId(identity.assetId);
  const imageUrl = trimId(identity.imageUrl);
  if (
    assetId &&
    diagrams.some((diagram) => trimId(diagram.assetId) === assetId)
  ) {
    return true;
  }
  if (
    imageUrl &&
    (diagrams.some((diagram) => trimId(diagram.diagramImageUrl) === imageUrl) ||
      diagramImageUrls.some((url) => url.trim() === imageUrl))
  ) {
    return true;
  }
  return false;
}

export function applyUploadQuestionDiagram(
  diagrams: Array<Record<string, unknown>>,
  storedUrl: string,
  opts: { partIndex?: number; label?: string } = {},
): { diagrams: Array<Record<string, unknown>>; diagramImageUrls: string[] } {
  const next = diagrams.map((diagram) => ({ ...diagram }));
  if (
    opts.partIndex !== undefined &&
    opts.partIndex >= 0 &&
    opts.partIndex < next.length
  ) {
    next[opts.partIndex] = {
      ...next[opts.partIndex],
      diagramImageUrl: storedUrl,
      ...(opts.label?.trim() ? { label: opts.label.trim() } : {}),
    };
  } else {
    next.push({
      label: opts.label?.trim() || null,
      diagramText: '',
      diagramSvg: null,
      diagramImageUrl: storedUrl,
      diagramVerifyStatus: 'skipped',
    });
  }
  return { diagrams: next, diagramImageUrls: urlsFromDiagrams(next) };
}

export function applyAttachQuestionDiagram(
  diagrams: Array<Record<string, unknown>>,
  diagramImageUrls: string[],
  opts: {
    assetId: string;
    imageUrl: string;
    partIndex?: number;
    label?: string | null;
    lowConfidence?: boolean;
  },
): { diagrams: Array<Record<string, unknown>>; diagramImageUrls: string[]; attached: boolean } {
  if (
    questionAlreadyHasDiagram(diagrams, diagramImageUrls, {
      assetId: opts.assetId,
      imageUrl: opts.imageUrl,
    })
  ) {
    return { diagrams, diagramImageUrls, attached: false };
  }

  const next = diagrams.map((diagram) => ({ ...diagram }));
  const label = opts.label?.trim() || null;
  if (
    opts.partIndex !== undefined &&
    opts.partIndex >= 0 &&
    opts.partIndex < next.length
  ) {
    next[opts.partIndex] = {
      ...next[opts.partIndex],
      diagramImageUrl: opts.imageUrl,
      assetId: opts.assetId,
      ...(label ? { label } : {}),
    };
  } else {
    next.push({
      label,
      diagramText: '',
      diagramSvg: null,
      diagramImageUrl: opts.imageUrl,
      diagramVerifyStatus: 'skipped',
      assetId: opts.assetId,
      lowConfidence: Boolean(opts.lowConfidence),
    });
  }
  return {
    diagrams: next,
    diagramImageUrls: urlsFromDiagrams(next),
    attached: true,
  };
}

/** Splice the slot out. Empty diagrams + URLs when the last (or all) slots go. */
export function applyRemoveQuestionDiagram(
  diagrams: Array<Record<string, unknown>>,
  opts: { partIndex?: number } = {},
): { diagrams: Array<Record<string, unknown>>; diagramImageUrls: string[] } {
  if (!diagrams.length) {
    return { diagrams: [], diagramImageUrls: [] };
  }
  const next = diagrams.map((diagram) => ({ ...diagram }));
  if (
    opts.partIndex !== undefined &&
    opts.partIndex >= 0 &&
    opts.partIndex < next.length
  ) {
    next.splice(opts.partIndex, 1);
  } else {
    next.length = 0;
  }
  return { diagrams: next, diagramImageUrls: urlsFromDiagrams(next) };
}
