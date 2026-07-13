import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { api } from './api';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export async function openFileUrl(fileUrl: string | null | undefined): Promise<void> {
  if (!fileUrl) return;

  let relativePath: string | null = fileUrl;
  try {
    const parsed = new URL(fileUrl, window.location.origin);
    const path = parsed.pathname;
    if (path.startsWith('/uploads/')) {
      relativePath = path.slice('/uploads/'.length);
    } else if (path.startsWith('/api/v1/files/')) {
      relativePath = path.slice('/api/v1/files/'.length);
    } else if (parsed.origin !== window.location.origin) {
      window.open(fileUrl, '_blank', 'noopener,noreferrer') ?? window.location.assign(fileUrl);
      return;
    } else {
      relativePath = path.replace(/^\/+/, '');
    }
  } catch {
    relativePath = fileUrl.startsWith('/uploads/') ? fileUrl.slice('/uploads/'.length) : fileUrl.replace(/^\/+/, '');
  }

  const win = window.open('', '_blank');

  try {
    const resp = await api.get(`/files/${relativePath}`, { responseType: 'blob' });
    const contentType = resp.headers['content-type'];
    const type = typeof contentType === 'string' ? contentType : undefined;
    const blob = resp.data instanceof Blob ? resp.data : new Blob([resp.data], { type });
    const objectUrl = URL.createObjectURL(blob);
    if (win) {
      win.location.href = objectUrl;
    } else {
      window.location.assign(objectUrl);
    }
  } catch {
    win?.close();
  }
}
