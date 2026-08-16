/** Public KB diagram account — not app file storage. Use as <img src>. */
export const KB_DIAGRAM_BLOB_HOST = 'vedorakbdiag.blob.core.windows.net';

function hostnameOf(fileUrl: string): string | null {
  try {
    return new URL(fileUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isKbDiagramBlobUrl(fileUrl: string): boolean {
  return hostnameOf(fileUrl) === KB_DIAGRAM_BLOB_HOST;
}

/**
 * Map a stored file URL (`/uploads/...`, relative key, or absolute blob URL)
 * to an API path suitable for authenticated `api.get` (`files/<key>`).
 * Returns null for pass-through URLs that should not go through the files proxy.
 */
export function toAuthFileApiPath(fileUrl: string | null | undefined): string | null {
  if (!fileUrl?.trim()) return null;
  const trimmed = fileUrl.trim();

  if (
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:')
  ) {
    return null;
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    if (isKbDiagramBlobUrl(trimmed)) return null;
    const blobKey = extractAzureBlobKey(trimmed);
    if (!blobKey) return null;
    return `files/${blobKey}`;
  }

  if (trimmed.startsWith('/files/')) {
    return trimmed.slice(1);
  }
  if (trimmed.startsWith('files/')) {
    return trimmed;
  }

  const relativePath = trimmed.startsWith('/uploads/')
    ? trimmed.slice('/uploads/'.length)
    : trimmed.replace(/^\/+/, '');
  if (!relativePath) return null;
  return `files/${relativePath}`;
}

/** True when the URL can be used directly as <img src> without auth fetch. */
export function isDirectImageUrl(fileUrl: string | null | undefined): boolean {
  if (!fileUrl?.trim()) return false;
  const trimmed = fileUrl.trim();
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return true;
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return false;
  if (isKbDiagramBlobUrl(trimmed)) return true;
  const host = hostnameOf(trimmed);
  return Boolean(host) && !host!.includes('.blob.core.windows.net');
}

function extractAzureBlobKey(fileUrl: string): string | null {
  try {
    const parsed = new URL(fileUrl);
    if (!parsed.hostname.includes('.blob.core.windows.net')) return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    return decodeURIComponent(parts.slice(1).join('/'));
  } catch {
    return null;
  }
}
