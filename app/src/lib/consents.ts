import { get, post } from './api';

export type ConsentKind = 'DATA_PROCESSING' | 'ANALYTICS' | 'AI_TRAINING' | 'MARKETING';

export type ConsentStatus = {
  kind: ConsentKind;
  active: boolean;
  grantedAt: string | null;
  revokedAt: string | null;
  policyVersion: string | null;
};

export function fetchConsents() {
  return get<ConsentStatus[]>('/privacy/consents');
}

export function isConsentActive(consents: ConsentStatus[] | undefined, kind: ConsentKind) {
  return consents?.find((consent) => consent.kind === kind)?.active ?? false;
}

export async function ensureAnalyticsConsent() {
  const consents = await fetchConsents();
  if (isConsentActive(consents, 'ANALYTICS')) return;
  await post('/privacy/consents/analytics', {});
}
