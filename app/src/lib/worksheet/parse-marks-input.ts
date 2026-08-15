const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Incomplete while typing: "", ".", "1.", "1.5e" */
export function parseMarksInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '.' || trimmed === '-.') return null;
  if (/[eE.]$/.test(trimmed)) return null;
  const next = Number(trimmed);
  if (!Number.isFinite(next) || next < 0) return null;
  return next;
}

export function commitMarksInput(raw: string, fallback: number): number {
  const parsed = parseMarksInput(raw);
  if (parsed != null) return parsed;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const next = Number(trimmed);
  if (Number.isFinite(next) && next >= 0) return next;
  return fallback;
}

export function isPersistedQuestionId(id: string | undefined | null): id is string {
  return Boolean(id && UUID_RE.test(id));
}
