import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { toast } from '../components/Toast';
import { api } from './api';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function resolveFileRequest(fileUrl: string): { url: string; filename: string; external: boolean } {
  const trimmed = fileUrl.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    const blobKey = extractBlobStorageKey(trimmed);
    if (blobKey) {
      return { url: `/files/${blobKey}`, filename: blobKey.split('/').pop() ?? 'download', external: false };
    }
    const filename = trimmed.split('/').pop()?.split('?')[0] ?? 'download';
    return { url: trimmed, filename, external: true };
  }

  const relativePath = trimmed.startsWith('/uploads/')
    ? trimmed.slice('/uploads/'.length)
    : trimmed.replace(/^\/+/, '');
  const filename = relativePath.split('/').pop() ?? 'download';
  return {
    url: `/files/${relativePath}`,
    filename,
    external: false,
  };
}

function extractBlobStorageKey(fileUrl: string): string | null {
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

export async function openFileUrl(
  fileUrl: string | null | undefined,
  options?: { download?: boolean; filename?: string },
): Promise<void> {
  if (!fileUrl) {
    toast('No file is attached.', 'error');
    return;
  }

  const { url, filename, external } = resolveFileRequest(fileUrl);
  const preferredName = options?.filename ?? filename;

  try {
    if (external && !options?.download) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }

    let blob: Blob;
    if (external) {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('fetch failed');
      blob = await resp.blob();
    } else {
      const resp = await api.get(url, { responseType: 'blob' });
      const contentType = typeof resp.headers?.['content-type'] === 'string'
        ? resp.headers['content-type']
        : 'application/octet-stream';
      blob = resp.data instanceof Blob
        ? (resp.data.type ? resp.data : new Blob([resp.data], { type: contentType }))
        : new Blob([resp.data], { type: contentType });
    }

    if (options?.download) {
      triggerBlobDownload(blob, preferredName);
      return;
    }

    const objectUrl = URL.createObjectURL(blob);
    const opened = window.open(objectUrl, '_blank', 'noopener,noreferrer');
    if (!opened) {
      triggerBlobDownload(blob, preferredName);
    }
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  } catch {
    toast('Could not open file. Try again.', 'error');
  }
}
