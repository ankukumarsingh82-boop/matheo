import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { post, tokens, get } from '../lib/api';
import { setSessionExpiredHandler } from '../lib/auth-session';
import type { Me } from '../lib/queries';
import { track } from '../lib/analytics';

type AuthState = {
  user: Me | null;
  ready: boolean;
  /** Persist tokens and load /users/me into React state (required before ProtectedRoute). */
  establishSession: (accessToken: string, refreshToken: string) => Promise<Me>;
  login: (email: string, password: string) => Promise<void>;
  /** DEV only — POST /auth/dev-login (disabled on Azure production backend). */
  loginDev: () => Promise<void>;
  loginWithGoogle: (idToken: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
};

export type GradeLevel = 'CLASS_7' | 'CLASS_8' | 'CLASS_9' | 'CLASS_10' | 'CLASS_11' | 'CLASS_12';
export type RegisterRole = 'STUDENT' | 'PARENT' | 'TEACHER';

export type RegisterInput = {
  email: string; password: string; name: string;
  role: RegisterRole;
  examDate?: string; targetGrade?: number; gradeLevel?: GradeLevel;
  childEmail?: string;
  tenantCode?: string;
  consentAnalytics?: boolean; consentMarketing?: boolean; consentAiTraining?: boolean;
};

const Ctx = createContext<AuthState | null>(null);

const DEMO_AUTO_LOGIN =
  !import.meta.env.PROD && (import.meta as any).env?.VITE_ENABLE_DEMO_AUTO_LOGIN === 'true';
const DEMO_EMAIL = (import.meta as any).env?.VITE_DEMO_EMAIL ?? 'ankukumarsingh82@gmail.com';
const DEMO_PASSWORD = (import.meta as any).env?.VITE_DEMO_PASSWORD ?? 'password1234';

const APP_HOME = '/app';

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
  const [ready, setReady] = useState(false);
  const navigate = useNavigate();

  const establishSession = useCallback(async (accessToken: string, refreshToken: string) => {
    tokens.set(accessToken, refreshToken);
    const me = await get<Me>('/users/me');
    setUser(me);
    return me;
  }, []);

  const clearSession = useCallback(() => {
    tokens.clear();
    sessionStorage.clear();
    setUser(null);
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      clearSession();
      navigate('/login', { replace: true });
    });
    return () => setSessionExpiredHandler(null);
  }, [clearSession, navigate]);

  useEffect(() => {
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
      const refresh = tokens.getRefresh();
      if (!access || !refresh) {
        clearSession();
        setReady(true);
        return;
      }
      try {
        if (shouldRefreshAccessToken(access)) {
          const t = await post<{ accessToken: string; refreshToken: string }>('/auth/refresh', {
            refreshToken: refresh,
          });
          await establishSession(t.accessToken, t.refreshToken);
        } else {
          await establishSession(access, refresh);
        }
      } catch {
        clearSession();
      } finally {
        setReady(true);
      }
    };
    init();
  }, [establishSession, clearSession]);

  const login = async (email: string, password: string) => {
    const t = await post<{ accessToken: string; refreshToken: string }>('/auth/login', { email, password });
    await establishSession(t.accessToken, t.refreshToken);
    track('auth.login', { method: 'password' });
    navigate(APP_HOME, { replace: true });
  };

  const loginDev = async () => {
    if (import.meta.env.PROD) {
      throw new Error('dev-login is not available in production builds');
    }
    const t = await post<{ accessToken: string; refreshToken: string }>('/auth/dev-login', {});
    await establishSession(t.accessToken, t.refreshToken);
    track('auth.login', { method: 'dev' });
  };

  const loginWithGoogle = async (idToken: string) => {
    const t = await post<{ accessToken: string; refreshToken: string }>('/auth/google/id-token', { idToken });
    await establishSession(t.accessToken, t.refreshToken);
    track('auth.login', { method: 'google' });
    navigate(APP_HOME, { replace: true });
  };

  const register = async (input: RegisterInput) => {
    const t = await post<{ accessToken: string; refreshToken: string }>('/auth/register', input);
    await establishSession(t.accessToken, t.refreshToken);
    track('auth.register', { role: input.role, targetGrade: input.targetGrade });
    navigate(APP_HOME, { replace: true });
  };

  const logout = async () => {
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
        await establishSession(t.accessToken, t.refreshToken);
        navigate(APP_HOME, { replace: true });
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
        loginDev,
        loginWithGoogle,
        register,
        logout,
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
