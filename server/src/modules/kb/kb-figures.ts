export type KbFigureSource = {
  imageUrl?: string | null;
  imageRequired?: boolean | null;
  diagramDescription?: string | null;
  diagrams?: unknown;
};

export type WorksheetDiagramMeta = {
  label: string | null;
  diagramImageUrl: string;
  diagramText?: string;
  diagramVerifyStatus: 'skipped';
};

export type KbFigureWorksheetMeta = {
  needsDiagram: boolean;
  diagramImageUrls: string[];
  diagrams: WorksheetDiagramMeta[];
  diagramText?: string;
  diagramTextStatus?: 'ready';
};

function trimUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function uniqueUrls(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const value of values) {
    const url = trimUrl(value);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls;
}

type ParsedKbDiagram = {
  url: string;
  description?: string;
};

function parseKbDiagramsJson(value: unknown): ParsedKbDiagram[] {
  if (!Array.isArray(value)) return [];
  const parsed: ParsedKbDiagram[] = [];
  for (const raw of value) {
    const item = (raw ?? {}) as Record<string, unknown>;
    const url = trimUrl(item.storage_uri ?? item.storageUri ?? item.image_url ?? item.url);
    if (!url) continue;
    const description =
      typeof item.description === 'string' && item.description.trim()
        ? item.description.trim()
        : undefined;
    parsed.push({ url, description });
  }
  return parsed;
}

/** Copy KB `image_url` + `diagrams[].storage_uri` onto worksheet question metadata. */
export function kbFiguresToWorksheetMeta(row: KbFigureSource): KbFigureWorksheetMeta {
  const fromJson = parseKbDiagramsJson(row.diagrams);
  const urls = uniqueUrls([row.imageUrl, ...fromJson.map((item) => item.url)]);
  const fallbackText =
    typeof row.diagramDescription === 'string' && row.diagramDescription.trim()
      ? row.diagramDescription.trim()
      : undefined;
  const diagrams: WorksheetDiagramMeta[] = urls.map((url, index) => {
    const match = fromJson.find((item) => item.url === url);
    return {
      label: urls.length > 1 ? `Figure ${index + 1}` : null,
      diagramImageUrl: url,
      ...(match?.description || fallbackText
        ? { diagramText: match?.description || fallbackText }
        : {}),
      diagramVerifyStatus: 'skipped',
    };
  });
  const captionParts = diagrams
    .map((diagram) => diagram.diagramText?.trim())
    .filter((text): text is string => Boolean(text));
  const combinedCaption = [...new Set(captionParts)].join('\n\n') || fallbackText;
  return {
    needsDiagram: Boolean(row.imageRequired) || urls.length > 0,
    diagramImageUrls: urls,
    diagrams,
    ...(combinedCaption
      ? { diagramText: combinedCaption, diagramTextStatus: 'ready' as const }
      : {}),
  };
}
