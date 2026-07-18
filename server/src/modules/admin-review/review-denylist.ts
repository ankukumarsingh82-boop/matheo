/**
 * Email-domain denylist for HITL review console noise filtering.
 * Config: REVIEW_DENIED_EMAIL_DOMAINS=vedora.load,vedora.local (comma-separated).
 * Defaults hide load-test / local demo accounts.
 */

const DEFAULT_DENIED_DOMAINS = ['vedora.load', 'vedora.local'];

export function parseDeniedEmailDomains(raw: string | undefined | null): string[] {
  const source = (raw ?? '').trim()
    ? raw!
    : DEFAULT_DENIED_DOMAINS.join(',');
  return source
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

/** Exact domain match after @ (case-insensitive). Invalid emails are not denied. */
export function isReviewDeniedEmail(
  email: string | null | undefined,
  deniedDomains: string[] = parseDeniedEmailDomains(process.env.REVIEW_DENIED_EMAIL_DOMAINS),
): boolean {
  if (!email || typeof email !== 'string') return false;
  const at = email.lastIndexOf('@');
  if (at < 0 || at === email.length - 1) return false;
  const domain = email.slice(at + 1).trim().toLowerCase();
  if (!domain) return false;
  return deniedDomains.includes(domain);
}
