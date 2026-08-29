export type OntologyConceptNameRow = {
  conceptCode: string;
  conceptId: string;
  conceptName: string;
};

export type KbConceptOption = {
  code: string;
  name: string;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function looksLikeOpaqueConceptId(tag: string): boolean {
  const value = tag.trim();
  if (!value) return true;
  if (/^c\d{2,}$/i.test(value)) return true;
  if (/^con[_-]/i.test(value)) return true;
  if (UUID_RE.test(value)) return true;
  return false;
}

export function humanizeConceptTag(tag: string): string {
  return tag
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function resolveConceptDisplayName(
  tag: string,
  ontologyName?: string | null,
): string | null {
  const code = tag.trim();
  if (!code || code.toLowerCase() === 'general') return null;
  const name = ontologyName?.trim() ?? '';
  if (name && !looksLikeOpaqueConceptId(name)) return name;
  if (looksLikeOpaqueConceptId(code)) return null;
  return humanizeConceptTag(code);
}

export function mapConceptTagsToOptions(
  tags: string[],
  ontology: OntologyConceptNameRow[],
): KbConceptOption[] {
  const namesByKey = new Map<string, string>();
  for (const row of ontology) {
    const name = row.conceptName.trim();
    if (!name) continue;
    if (row.conceptCode.trim()) namesByKey.set(row.conceptCode.trim(), name);
    if (row.conceptId.trim()) namesByKey.set(row.conceptId.trim(), name);
  }

  const items: KbConceptOption[] = [];
  const seen = new Set<string>();
  for (const tag of tags) {
    const code = tag.trim();
    if (!code || seen.has(code)) continue;
    const name = resolveConceptDisplayName(code, namesByKey.get(code));
    if (!name) continue;
    seen.add(code);
    items.push({ code, name });
  }

  items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return items;
}
