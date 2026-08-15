export const WORKSHEET_API_UNREACHABLE_MESSAGE =
  'Could not reach the worksheet API. Make sure the backend is running on port 4000, then retry.';

export function formatWorksheetApiError(raw: string, status?: number): string {
  const text = raw.trim();
  if (
    status === 502 ||
    status === 503 ||
    /Cannot (POST|GET|PUT|PATCH|DELETE) \//i.test(text) ||
    /Failed to fetch|NetworkError|ECONNREFUSED/i.test(text)
  ) {
    return WORKSHEET_API_UNREACHABLE_MESSAGE;
  }
  return text || (status ? `Request failed (${status})` : 'Upload failed');
}
