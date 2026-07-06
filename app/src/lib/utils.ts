import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { api } from './api';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export async function openFileUrl(fileUrl: string | null | undefined): Promise<void> {
  if (!fileUrl) return;

  const relativePath = fileUrl.startsWith('/uploads/') ? fileUrl.slice('/uploads/'.length) : fileUrl;

  const win = window.open('', '_blank');
  if (!win) return;

  try {
    const resp = await api.get(`/files/${relativePath}`, { responseType: 'blob' });
    win.location.href = URL.createObjectURL(new Blob([resp.data]));
  } catch {
    win.close();
  }
}
