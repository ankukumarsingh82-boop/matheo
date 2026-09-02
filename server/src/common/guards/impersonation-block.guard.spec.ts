import { isBlockedWhileImpersonating } from './impersonation-block.guard';

describe('isBlockedWhileImpersonating', () => {
  it('allows joining a school', () => {
    expect(isBlockedWhileImpersonating('POST', '/users/me/join-school')).toBe(false);
    expect(isBlockedWhileImpersonating('POST', '/api/v1/users/me/join-school')).toBe(false);
  });

  it('allows other teacher account writes and export', () => {
    expect(isBlockedWhileImpersonating('PATCH', '/users/me')).toBe(false);
    expect(isBlockedWhileImpersonating('PATCH', '/users/me/target')).toBe(false);
    expect(isBlockedWhileImpersonating('POST', '/users/me/password')).toBe(false);
    expect(isBlockedWhileImpersonating('DELETE', '/users/me')).toBe(false);
    expect(isBlockedWhileImpersonating('GET', '/users/me/export')).toBe(false);
  });

  it('still blocks auth login and related auth routes', () => {
    expect(isBlockedWhileImpersonating('POST', '/auth/login')).toBe(true);
    expect(isBlockedWhileImpersonating('POST', '/api/v1/auth/login')).toBe(true);
    expect(isBlockedWhileImpersonating('POST', '/auth/register')).toBe(true);
    expect(isBlockedWhileImpersonating('POST', '/auth/refresh')).toBe(true);
    expect(isBlockedWhileImpersonating('POST', '/auth')).toBe(true);
  });
});
