type WorksheetQuestionOption = { key: string; text: string };

function parseOptionsValue(options: unknown): WorksheetQuestionOption[] | undefined {
  if (!options) return undefined;

  if (typeof options === 'string') {
    const trimmed = options.trim();
    if (!trimmed) return undefined;
    try {
      return parseOptionsValue(JSON.parse(trimmed));
    } catch {
      return undefined;
    }
  }

  if (Array.isArray(options)) {
    return options
      .map((entry, index) => {
        if (typeof entry === 'string') {
          const match = entry.match(/^([A-D])[.)]\s*(.+)$/i);
          if (match) return { key: match[1].toUpperCase(), text: match[2].trim() };
          return { key: String.fromCharCode(65 + index), text: entry };
        }
        if (Array.isArray(entry) && entry.length >= 2) {
          return { key: String(entry[0]).toUpperCase(), text: String(entry[1]) };
        }
        if (entry && typeof entry === 'object') {
          const row = entry as Record<string, unknown>;
          const text = String(row.text ?? row.label ?? row.value ?? row.option ?? row.body ?? '');
          if (!text) return null;
          return {
            key: String(row.key ?? row.option_key ?? String.fromCharCode(65 + index)).toUpperCase(),
            text,
          };
        }
        return null;
      })
      .filter((row): row is WorksheetQuestionOption => Boolean(row?.text));
  }

  if (typeof options === 'object' && options !== null) {
    const obj = options as Record<string, unknown>;
    if (Array.isArray(obj.choices)) return parseOptionsValue(obj.choices);
    if (Array.isArray(obj.options)) return parseOptionsValue(obj.options);

    const entries = Object.entries(obj).flatMap(([key, value]) => {
      if (typeof value === 'string') {
        const letter = key.match(/^option[_\s-]?([a-d])$/i)?.[1] ?? (/^[a-d]$/i.test(key) ? key : null);
        return letter ? [[letter.toUpperCase(), value] as const] : [[key.toUpperCase(), value] as const];
      }
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const nested = value as Record<string, unknown>;
        const text = String(nested.text ?? nested.label ?? nested.value ?? '');
        if (!text) return [];
        const letter = key.match(/^option[_\s-]?([a-d])$/i)?.[1] ?? (/^[a-d]$/i.test(key) ? key : null);
        return [[(letter ?? key).toUpperCase(), text] as const];
      }
      return [];
    });

    if (entries.length >= 2) {
      return entries.map(([key, text]) => ({ key, text: String(text) }));
    }
  }

  return undefined;
}

export function extractMcqOptionsFromBody(body: string): WorksheetQuestionOption[] {
  const options: WorksheetQuestionOption[] = [];
  const patterns = [
    /\(([A-D])\)\s*([^\n(]+)/g,
    /(?:^|\n)\s*([A-D])[.)]\s*([^\n]+)/g,
  ];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(body)) !== null) {
      const key = match[1].toUpperCase();
      if (options.some((option) => option.key === key)) continue;
      options.push({ key, text: match[2].trim().slice(0, 500) });
    }
    if (options.length >= 2) break;
  }

  return options.slice(0, 4);
}

export function parseWorksheetQuestionOptions(
  options: unknown,
  prompt?: string | null,
  questionType?: string | null,
): WorksheetQuestionOption[] | undefined {
  const parsed = parseOptionsValue(options);
  if (parsed?.length) return parsed;

  const isMcq = String(questionType ?? '').toLowerCase() === 'mcq';
  if (!isMcq || !prompt?.trim()) return undefined;

  const extracted = extractMcqOptionsFromBody(prompt);
  return extracted.length >= 2 ? extracted : undefined;
}

export function buildQuickWorksheetTitle(
  chapters: Array<{ title?: string | null; chapterNumber?: number | null }>,
): string {
  if (!chapters.length) return 'Worksheet';

  const titles = chapters
    .map((chapter) => chapter.title?.trim())
    .filter((title): title is string => Boolean(title));

  if (titles.length === 1) return titles[0];
  if (titles.length === 2) return `${titles[0]} & ${titles[1]}`;
  if (titles.length <= 3) return titles.join(' · ');

  const numbers = chapters
    .map((chapter) => chapter.chapterNumber)
    .filter((value): value is number => Number.isFinite(value));
  if (numbers.length) return `Chapters ${numbers.join(', ')}`;

  return titles.slice(0, 2).join(' · ');
}
