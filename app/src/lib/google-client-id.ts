import { get } from './api';

const STATIC_GOOGLE_CLIENT_ID = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID ?? '';

let resolvedGoogleClientId = STATIC_GOOGLE_CLIENT_ID;
let pendingGoogleClientId: Promise<string> | null = null;

export function getStaticGoogleClientId() {
  return STATIC_GOOGLE_CLIENT_ID;
}

export async function resolveGoogleClientId() {
  if (resolvedGoogleClientId) {
    return resolvedGoogleClientId;
  }
  if (!pendingGoogleClientId) {
    pendingGoogleClientId = get<{ clientId?: string }>('/auth/google/config')
      .then((payload) => payload?.clientId?.trim() ?? '')
      .catch(() => '')
      .then((clientId) => {
        resolvedGoogleClientId = clientId;
        return clientId;
      })
      .finally(() => {
        pendingGoogleClientId = null;
      });
  }
  return pendingGoogleClientId;
}
