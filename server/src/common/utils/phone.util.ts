const INDIA_DIAL = '91';

/** Normalize Indian mobile numbers to E.164 (`+91XXXXXXXXXX`). Returns null if invalid. */
export function normalizeIndiaPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return null;

  let national = digits;
  if (national.startsWith('00')) national = national.slice(2);
  if (national.startsWith(INDIA_DIAL) && national.length === 12) {
    national = national.slice(2);
  }
  if (national.length === 11 && national.startsWith('0')) {
    national = national.slice(1);
  }
  if (national.length !== 10) return null;
  if (!/^[6-9]/.test(national)) return null;
  return `+${INDIA_DIAL}${national}`;
}

export function phoneToMsg91Mobile(e164: string): string {
  return e164.replace(/^\+/, '');
}

export function maskPhone(e164: string): string {
  const digits = e164.replace(/\D/g, '');
  if (digits.length < 4) return e164;
  return `+${digits.slice(0, digits.length - 10)}${'•'.repeat(6)}${digits.slice(-4)}`;
}

export function looksLikePhone(raw: string): boolean {
  return normalizeIndiaPhone(raw) != null && !raw.includes('@');
}
