import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const API_BASE = (import.meta as any).env?.VITE_API_BASE_URL ?? '/api/v1';

function backendOrigin(): string {
  if (API_BASE.startsWith('http://') || API_BASE.startsWith('https://')) {
    const url = new URL(API_BASE);
    return url.origin;
  }
  return '';
}

export function resolveFileUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const origin = backendOrigin();
  return origin ? `${origin}${url}` : url;
}
