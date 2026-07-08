import type { WorksheetDraft } from '../queries';

type ChapterSelectionLike = {
  title?: string;
  chapterNumber?: number;
};

export function buildQuickWorksheetTitle(chapters: ChapterSelectionLike[]): string {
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
  if (numbers.length) {
    return `Chapters ${numbers.join(', ')}`;
  }

  return titles.slice(0, 2).join(' · ');
}

export function resolveWorksheetDisplayTitle(draft: WorksheetDraft): string {
  const metadata = (draft.metadata ?? {}) as Record<string, unknown>;
  const selections = Array.isArray(metadata.chapterSelections)
    ? (metadata.chapterSelections as ChapterSelectionLike[])
    : [];

  if (selections.length) {
    return buildQuickWorksheetTitle(selections);
  }

  if (/quick worksheet$/i.test(draft.title) && draft.chapterLabel) {
    return draft.chapterLabel.replace(/^Ch\s+/i, 'Chapter ').replace(/,\s*/g, ' · ');
  }

  return draft.title;
}
