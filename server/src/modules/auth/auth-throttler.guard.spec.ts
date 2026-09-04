import { authThrottleTracker, isLoginPath } from './auth-throttler.guard';

describe('authThrottleTracker', () => {
  it('keys POST /auth/login by IP and normalized email', () => {
    expect(
      authThrottleTracker({
        ip: '10.1.1.8',
        originalUrl: '/api/v1/auth/login',
        body: { email: '  Student.01@School.edu ' },
      }),
    ).toBe('login:10.1.1.8|student.01@school.edu');
  });

  it('keys POST /auth/login by IP and phone when email is absent', () => {
    expect(
      authThrottleTracker({
        ip: '10.1.1.8',
        originalUrl: '/api/v1/auth/login',
        body: { phone: '+91 98765 43210' },
      }),
    ).toBe('login:10.1.1.8|919876543210');
  });

  it('does not collapse a NAT of many emails onto one login bucket', () => {
    const a = authThrottleTracker({
      ip: '10.1.1.8',
      url: '/api/v1/auth/login',
      body: { email: 'a@vedora.load' },
    });
    const b = authThrottleTracker({
      ip: '10.1.1.8',
      url: '/api/v1/auth/login',
      body: { email: 'b@vedora.load' },
    });
    expect(a).not.toBe(b);
  });

  it('keeps register (and other auth) keyed by IP only', () => {
    expect(
      authThrottleTracker({
        ip: '10.1.1.8',
        originalUrl: '/api/v1/auth/register',
        body: { email: 'new@vedora.load' },
      }),
    ).toBe('10.1.1.8');
  });

  it('prefers req.ips from a trusted proxy', () => {
    expect(
      authThrottleTracker({
        ip: '127.0.0.1',
        ips: ['203.0.113.9'],
        originalUrl: '/api/v1/auth/login',
        body: { email: 'a@x.com' },
      }),
    ).toBe('login:203.0.113.9|a@x.com');
  });

  it('matches login paths with or without a trailing slash', () => {
    expect(isLoginPath('/api/v1/auth/login')).toBe(true);
    expect(isLoginPath('/api/v1/auth/login/')).toBe(true);
    expect(isLoginPath('/api/v1/auth/login?x=1')).toBe(true);
    expect(isLoginPath('/api/v1/auth/logout')).toBe(false);
  });
});
