import { get } from './api';

/** Must be a static `import.meta.env.VITE_*` access so Vite inlines it at build time. */
const STATIC_GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';

const GOOGLE_CLIENT_ID_RE = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/i;

function sanitizeGoogleClientId(value: string | undefined | null): string {
  const cid = value?.trim() ?? '';
  return GOOGLE_CLIENT_ID_RE.test(cid) ? cid : '';
}

let resolvedGoogleClientId = sanitizeGoogleClientId(STATIC_GOOGLE_CLIENT_ID);
let pendingGoogleClientId: Promise<string> | null = null;

export function getStaticGoogleClientId() {
  return resolvedGoogleClientId || sanitizeGoogleClientId(STATIC_GOOGLE_CLIENT_ID);
}

export async function resolveGoogleClientId() {
  if (resolvedGoogleClientId) {
    return resolvedGoogleClientId;
  }
  if (!pendingGoogleClientId) {
    pendingGoogleClientId = get<{ clientId?: string }>('/auth/google/config')
      .then((payload) => sanitizeGoogleClientId(payload?.clientId))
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
