import type { WorksheetDraft } from './queries';

export type RecentPublication = {
  assignmentId: string;
  worksheetId: string;
  title: string;
  publishedAt: string;
};

export function collectRecentPublications(worksheets: WorksheetDraft[], limit?: number): RecentPublication[] {
  const items: RecentPublication[] = [];
  for (const worksheet of worksheets) {
    for (const publication of worksheet.publishedAssignments) {
      if (!publication.publishedAt) continue;
      items.push({
        assignmentId: publication.id,
        worksheetId: worksheet.id,
        title: publication.title || worksheet.title,
        publishedAt: publication.publishedAt,
      });
    }
  }
  const sorted = items.sort(
    (left, right) => new Date(right.publishedAt).getTime() - new Date(left.publishedAt).getTime(),
  );
  return limit != null ? sorted.slice(0, limit) : sorted;
}

export function formatRelativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently';

  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return 'Just now';

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;

  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;

  const months = Math.round(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;

  const years = Math.round(months / 12);
  return `${years} year${years === 1 ? '' : 's'} ago`;
}
