export type IdentifierChannel = 'email' | 'phone';

export type AuthIdentifierPayload = {
  email?: string;
  phone?: string;
};

export function nationalPhoneDigits(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function isValidIdentifier(channel: IdentifierChannel, value: string): boolean {
  if (channel === 'email') {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
  }
  return /^[6-9]\d{9}$/.test(nationalPhoneDigits(value));
}

export function buildIdentifierPayload(channel: IdentifierChannel, value: string): AuthIdentifierPayload {
  if (channel === 'phone') {
    return { phone: nationalPhoneDigits(value) };
  }
  return { email: value.trim().toLowerCase() };
}

export function maskEmail(value: string): string {
  const [local, domain] = value.split('@');
  if (!local || !domain) return value;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'•'.repeat(Math.max(1, local.length - visible.length))}@${domain}`;
}

export function maskPhone(value: string): string {
  const digits = nationalPhoneDigits(value);
  if (digits.length < 4) return value;
  return `+91 ••••••${digits.slice(-4)}`;
}

export function maskIdentifier(channel: IdentifierChannel, value: string): string {
  return channel === 'phone' ? maskPhone(value) : maskEmail(value);
}
