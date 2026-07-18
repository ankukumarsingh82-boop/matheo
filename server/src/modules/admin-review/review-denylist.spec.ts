import { isReviewDeniedEmail, parseDeniedEmailDomains } from './review-denylist';

describe('review-denylist', () => {
  const domains = parseDeniedEmailDomains('vedora.load,vedora.local');

  it('denies load-test and local domains', () => {
    expect(isReviewDeniedEmail('loadtest.student.01@vedora.load', domains)).toBe(true);
    expect(isReviewDeniedEmail('demo@vedora.local', domains)).toBe(true);
  });

  it('allows normal emails', () => {
    expect(isReviewDeniedEmail('teacher@school.edu', domains)).toBe(false);
    expect(isReviewDeniedEmail('someone@evilvedora.load', domains)).toBe(false);
  });

  it('does not deny invalid or missing emails', () => {
    expect(isReviewDeniedEmail(null, domains)).toBe(false);
    expect(isReviewDeniedEmail('not-an-email', domains)).toBe(false);
    expect(isReviewDeniedEmail('', domains)).toBe(false);
  });

  it('defaults to vedora.load and vedora.local when env empty', () => {
    expect(parseDeniedEmailDomains('')).toEqual(['vedora.load', 'vedora.local']);
    expect(parseDeniedEmailDomains(undefined)).toEqual(['vedora.load', 'vedora.local']);
  });
});
