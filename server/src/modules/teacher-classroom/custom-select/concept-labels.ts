export type OntologyConceptNameRow = {
  conceptCode: string;
  conceptId: string;
  conceptName: string;
};

export type KbConceptOption = {
  code: string;
  name: string;
  codes: string[];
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

const CONCEPT_STOPWORDS = new Set(['a', 'an', 'the', 'of', 'in', 'for', 'and', 'to', 'on', 'with']);

export function singularizeConceptToken(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  if (/(?:sh|ch|x|z|ss)es$/.test(token) && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

/** Fold a teacher-facing name so light variants share one dropdown option. */
export function foldConceptName(name: string): string {
  const ascii = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const cleaned = ascii
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const tokens = cleaned
    .split(/\s+/)
    .filter((token) => token && !CONCEPT_STOPWORDS.has(token))
    .map(singularizeConceptToken)
    .filter(Boolean)
    .sort();
  return tokens.join(' ') || cleaned;
}

export function normalizeConceptName(name: string): string {
  return foldConceptName(name);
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
  const ontologyCodes = new Set<string>();
  for (const row of ontology) {
    const name = row.conceptName.trim();
    if (!name) continue;
    if (row.conceptCode.trim()) {
      namesByKey.set(row.conceptCode.trim(), name);
      ontologyCodes.add(row.conceptCode.trim());
    }
    if (row.conceptId.trim()) namesByKey.set(row.conceptId.trim(), name);
  }

  const groups = new Map<string, { name: string; codes: string[] }>();
  const seenTags = new Set<string>();
  for (const tag of tags) {
    const code = tag.trim();
    if (!code || seenTags.has(code)) continue;
    const name = resolveConceptDisplayName(code, namesByKey.get(code));
    if (!name) continue;
    seenTags.add(code);
    const key = foldConceptName(name);
    const existing = groups.get(key);
    if (existing) {
      if (!existing.codes.includes(code)) existing.codes.push(code);
      if (name.trim().length < existing.name.trim().length) existing.name = name.trim();
      continue;
    }
    groups.set(key, { name: name.trim(), codes: [code] });
  }

  const items = [...groups.values()].map((group) => ({
    name: group.name,
    codes: group.codes,
    code: group.codes.find((item) => ontologyCodes.has(item)) ?? group.codes[0],
  }));
  items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return items;
}

export function conceptCodesForSelection(
  requested: string,
  options: KbConceptOption[],
): string[] {
  const code = requested.trim();
  if (!code) return [];
  const group = options.find((item) => item.code === code || item.codes.includes(code));
  return group ? group.codes : [code];
}
