import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { post, tokens, get, AUTH_REQUEST_TIMEOUT_MS, startImpersonation, stopImpersonation, isImpersonating, isUnauthorizedSessionError } from '../lib/api';
import type { AuthIdentifierPayload } from '../lib/auth-identifier';
import { setSessionExpiredHandler } from '../lib/auth-session';
import type { Me } from '../lib/queries';
import { impersonateTeacher } from '../lib/queries';
import { track } from '../lib/analytics';

type AuthState = {
  user: Me | null;
  ready: boolean;
  /** Persist tokens and load /users/me into React state (required before ProtectedRoute). */
  establishSession: (accessToken: string, refreshToken: string) => Promise<Me>;
  login: (identifier: AuthIdentifierPayload, password: string) => Promise<void>;
  loginWithOtp: (identifier: AuthIdentifierPayload, code: string) => Promise<void>;
  loginWithGoogle: (idToken: string) => Promise<GoogleLoginResult>;
  logout: () => Promise<void>;
  impersonate: (teacherId: string, options?: { asAdmin?: boolean }) => Promise<void>;
  exitImpersonation: () => Promise<void>;
};

export type GoogleLoginResult = {
  onboardingRequired: boolean;
  isNewUser: boolean;
  homePath: string;
};

type GoogleAuthResponse = GoogleLoginResult & {
  accessToken: string;
  refreshToken: string;
};

export type GradeLevel = 'CLASS_6' | 'CLASS_7' | 'CLASS_8' | 'CLASS_9' | 'CLASS_10' | 'CLASS_11' | 'CLASS_12';

const Ctx = createContext<AuthState | null>(null);

const DEMO_AUTO_LOGIN =
  !import.meta.env.PROD && (import.meta as any).env?.VITE_ENABLE_DEMO_AUTO_LOGIN === 'true';
const DEMO_EMAIL = (import.meta as any).env?.VITE_DEMO_EMAIL ?? 'ankukumarsingh82@gmail.com';
const DEMO_PASSWORD = (import.meta as any).env?.VITE_DEMO_PASSWORD ?? 'password1234';

const APP_HOME = '/app';
const TEACHER_HOME = '/app/teacher';
const ADMIN_HOME = '/app/admin/review';
const PRINCIPAL_HOME = '/app/principal';

export function getHomePathForRole(role?: Me['role']) {
  if (role === 'ADMIN') return ADMIN_HOME;
  if (role === 'TEACHER') return TEACHER_HOME;
  if (role === 'PRINCIPAL') return PRINCIPAL_HOME;
  return APP_HOME;
}

function getJwtExpiryMs(token: string): number | null {
  try {
    const [, payload] = token.split('.');
    if (!payload) return null;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const decoded = JSON.parse(atob(padded)) as { exp?: number };
    return typeof decoded.exp === 'number' ? decoded.exp * 1000 : null;
  } catch {
    return null;
  }
}

function shouldRefreshAccessToken(token: string): boolean {
  const expiryMs = getJwtExpiryMs(token);
  if (!expiryMs) return false;
  return expiryMs <= Date.now() + 30_000;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [ready, setReady] = useState(() => !tokens.get());
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const establishSession = useCallback(async (accessToken: string, refreshToken: string) => {
    queryClient.clear();
    tokens.set(accessToken, refreshToken);
    const me = await get<Me>('/users/me', undefined, { timeout: AUTH_REQUEST_TIMEOUT_MS });
    setUser(me);
    return me;
  }, [queryClient]);

  const clearSession = useCallback(() => {
    queryClient.clear();
    tokens.clear();
    sessionStorage.clear();
    setUser(null);
  }, [queryClient]);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      clearSession();
      navigate('/login', { replace: true });
    });
    return () => setSessionExpiredHandler(null);
  }, [clearSession, navigate]);

  useEffect(() => {
    const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

    const restoreSavedSession = async (access: string, refresh: string | null) => {
      if (refresh && shouldRefreshAccessToken(access)) {
        const t = await post<{ accessToken: string; refreshToken: string }>('/auth/refresh', {
          refreshToken: refresh,
        });
        await establishSession(t.accessToken, t.refreshToken);
        return;
      }
      const me = await get<Me>('/users/me', undefined, { timeout: AUTH_REQUEST_TIMEOUT_MS });
      setUser(me);
    };

    const init = async () => {
      if (!tokens.get()) {
        if (!DEMO_AUTO_LOGIN) {
          setReady(true);
          return;
        }
        try {
          const t = await post<{ accessToken: string; refreshToken: string }>('/auth/login', {
            email: DEMO_EMAIL,
            password: DEMO_PASSWORD,
          });
          await establishSession(t.accessToken, t.refreshToken);
        } catch {
          /* seed missing or backend down */
        } finally {
          setReady(true);
        }
        return;
      }
      const access = tokens.get();
      if (isImpersonating()) {
        if (access) {
          try {
            const me = await get<Me>('/users/me', undefined, { timeout: AUTH_REQUEST_TIMEOUT_MS });
            setUser(me);
            setReady(true);
            return;
          } catch {
            /* fall through to restore principal session */
          }
        }
        const restored = stopImpersonation();
        if (restored) {
          try {
            await establishSession(restored.accessToken, restored.refreshToken);
          } catch (error) {
            if (isUnauthorizedSessionError(error)) clearSession();
          }
        } else {
          clearSession();
        }
        setReady(true);
        return;
      }
      for (let attempt = 0; ; attempt += 1) {
        const savedAccess = tokens.get();
        const savedRefresh = tokens.getRefresh();
        if (!savedAccess) {
          clearSession();
          setReady(true);
          return;
        }
        try {
          await restoreSavedSession(savedAccess, savedRefresh);
          setReady(true);
          return;
        } catch (error) {
          if (isUnauthorizedSessionError(error) || !tokens.get()) {
            clearSession();
            setReady(true);
            return;
          }
          await sleep(Math.min(1500 * (attempt + 1), 8000));
        }
      }
    };
    init();
  }, [establishSession, clearSession]);

  const login = async (identifier: AuthIdentifierPayload, password: string) => {
    const t = await post<{ accessToken: string; refreshToken: string }>(
      '/auth/login',
      { ...identifier, password },
      { timeout: AUTH_REQUEST_TIMEOUT_MS },
    );
    const me = await establishSession(t.accessToken, t.refreshToken);
    track('auth.login', { method: 'password', channel: identifier.phone ? 'phone' : 'email' });
    navigate(getHomePathForRole(me.role), { replace: true });
  };

  const loginWithOtp = async (identifier: AuthIdentifierPayload, code: string) => {
    const t = await post<{ accessToken: string; refreshToken: string }>(
      '/auth/verify-login-otp',
      { ...identifier, code },
      { timeout: AUTH_REQUEST_TIMEOUT_MS },
    );
    const me = await establishSession(t.accessToken, t.refreshToken);
    track('auth.login', { method: 'otp', channel: identifier.phone ? 'phone' : 'email' });
    navigate(getHomePathForRole(me.role), { replace: true });
  };

  const loginWithGoogle = async (idToken: string): Promise<GoogleLoginResult> => {
    const t = await post<GoogleAuthResponse>(
      '/auth/google/id-token',
      { idToken },
      { timeout: AUTH_REQUEST_TIMEOUT_MS },
    );
    const me = await establishSession(t.accessToken, t.refreshToken);
    track('auth.login', {
      method: 'google',
      onboardingRequired: t.onboardingRequired,
      isNewUser: t.isNewUser,
    });
    return {
      onboardingRequired: t.onboardingRequired,
      isNewUser: t.isNewUser,
      homePath: getHomePathForRole(me.role),
    };
  };

  const impersonate = async (teacherId: string, options?: { asAdmin?: boolean }) => {
    const asAdmin = options?.asAdmin ?? Boolean(user?.adminConsoleAccess);
    const result = await impersonateTeacher(teacherId, asAdmin ? 'admin' : 'principal');
    startImpersonation(result.accessToken, {
      returnPath: asAdmin ? ADMIN_HOME : PRINCIPAL_HOME,
      kind: asAdmin ? 'admin' : 'principal',
    });
    queryClient.clear();
    const me = await get<Me>('/users/me', undefined, { timeout: AUTH_REQUEST_TIMEOUT_MS });
    setUser(me);
    navigate(TEACHER_HOME, { replace: true });
  };

  const exitImpersonation = async () => {
    const restored = stopImpersonation();
    queryClient.clear();
    if (!restored) {
      setUser(null);
      navigate('/login', { replace: true });
      return;
    }
    const me = await get<Me>('/users/me', undefined, { timeout: AUTH_REQUEST_TIMEOUT_MS });
    setUser(me);
    navigate(restored.returnPath || getHomePathForRole(me.role), { replace: true });
  };

  const logout = async () => {
    if (isImpersonating()) {
      await exitImpersonation();
      return;
    }
    track('auth.logout');
    const refresh = tokens.getRefresh();
    try {
      if (refresh) await post('/auth/logout', { refreshToken: refresh });
    } catch {
      /* expired access — still clear locally */
    }
    clearSession();
    if (DEMO_AUTO_LOGIN) {
      try {
        const t = await post<{ accessToken: string; refreshToken: string }>('/auth/login', {
          email: DEMO_EMAIL,
          password: DEMO_PASSWORD,
        });
        const me = await establishSession(t.accessToken, t.refreshToken);
        navigate(getHomePathForRole(me.role), { replace: true });
        return;
      } catch { /* fall through */ }
    }
    navigate('/login', { replace: true });
  };

  return (
    <Ctx.Provider
      value={{
        user,
        ready,
        establishSession,
        login,
        loginWithOtp,
        loginWithGoogle,
        logout,
        impersonate,
        exitImpersonation,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider not mounted');
  return v;
}
