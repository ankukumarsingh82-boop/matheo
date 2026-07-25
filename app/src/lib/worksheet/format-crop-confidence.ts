/** Format a 0–1 crop confidence as a percentage label, e.g. "82%". */
export function formatCropConfidence(confidence?: number): string | null {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return null;
  return `${Math.round(Math.min(1, Math.max(0, confidence)) * 100)}%`;
}

/** Caption under a page-figure thumb: "Fig. 6.3 · 82%" or "… · 68% · needs review". */
export function formatPageAssetCaption(asset: {
  figLabel?: string | null;
  caption?: string | null;
  page?: number;
  confidence?: number;
  lowConfidence?: boolean;
}, options?: { pagePrefix?: string; reviewLabel?: string }): string {
  const pagePrefix = options?.pagePrefix ?? 'p.';
  const reviewLabel = options?.reviewLabel ?? 'needs review';
  const title = asset.figLabel || asset.caption || `${pagePrefix}${asset.page ?? '?'}`;
  const parts = [title];
  const pct = formatCropConfidence(asset.confidence);
  if (pct) parts.push(pct);
  if (asset.lowConfidence) parts.push(reviewLabel);
  return parts.join(' · ');
}
