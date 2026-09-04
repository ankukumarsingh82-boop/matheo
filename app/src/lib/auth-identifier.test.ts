import { buildIdentifierPayload, isValidIdentifier, maskIdentifier, nationalPhoneDigits } from './auth-identifier';

describe('auth identifier helpers', () => {
  it('validates email and Indian mobile numbers', () => {
    expect(isValidIdentifier('email', 'ada@example.com')).toBe(true);
    expect(isValidIdentifier('email', 'nope')).toBe(false);
    expect(isValidIdentifier('phone', '9876543210')).toBe(true);
    expect(isValidIdentifier('phone', '5876543210')).toBe(false);
  });

  it('builds API payloads', () => {
    expect(buildIdentifierPayload('email', ' Ada@Example.com ')).toEqual({ email: 'ada@example.com' });
    expect(buildIdentifierPayload('phone', '+91 98765 43210')).toEqual({ phone: '9876543210' });
  });

  it('masks identifiers', () => {
    expect(maskIdentifier('email', 'ada@example.com')).toContain('@example.com');
    expect(maskIdentifier('phone', '9876543210')).toContain('3210');
    expect(nationalPhoneDigits('919876543210')).toBe('9876543210');
  });
});
