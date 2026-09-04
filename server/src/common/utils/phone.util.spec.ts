import { looksLikePhone, maskPhone, normalizeIndiaPhone, phoneToMsg91Mobile } from './phone.util';

describe('normalizeIndiaPhone', () => {
  it('accepts 10-digit national numbers', () => {
    expect(normalizeIndiaPhone('9876543210')).toBe('+919876543210');
  });

  it('accepts +91 and 91 prefixes', () => {
    expect(normalizeIndiaPhone('+91 98765 43210')).toBe('+919876543210');
    expect(normalizeIndiaPhone('919876543210')).toBe('+919876543210');
  });

  it('rejects invalid lengths and starting digits', () => {
    expect(normalizeIndiaPhone('12345')).toBeNull();
    expect(normalizeIndiaPhone('0876543210')).toBeNull();
    expect(normalizeIndiaPhone('5876543210')).toBeNull();
  });
});

describe('phone helpers', () => {
  it('strips plus for MSG91', () => {
    expect(phoneToMsg91Mobile('+919876543210')).toBe('919876543210');
  });

  it('masks keeping last four digits', () => {
    expect(maskPhone('+919876543210')).toContain('3210');
    expect(maskPhone('+919876543210')).not.toContain('987654');
  });

  it('detects phone-like input', () => {
    expect(looksLikePhone('9876543210')).toBe(true);
    expect(looksLikePhone('you@example.com')).toBe(false);
  });
});
