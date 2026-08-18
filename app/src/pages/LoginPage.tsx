import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Glyph } from '../components/onboarding/Glyph';
import { AuthField, AuthHeroArtwork, AuthShell } from '../components/auth/AuthFrame';
import { getHomePathForRole, useAuth } from '../context/AuthContext';
import {
  apiErrorMessage,
  isRequestTimeoutError,
  isTooManyRequestsError,
  LOGIN_BUSY_MESSAGE,
  post,
  retryAfterDelayMs,
} from '../lib/api';
import { GOOGLE_BUTTON_MAX_WIDTH, getGoogleButtonWidth, observeGoogleButtonResize } from '../lib/google-button';
import { getStaticGoogleClientId, resolveGoogleClientId } from '../lib/google-client-id';
import '../styles/auth.css';
import '../styles/onboarding.css';

const PENDING_ONBOARDING_KEY = 'mathema.onboarding.pending';

const LOGIN_429_RETRIES = 2;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isEmailNotVerified(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const response = (error as { response?: { data?: { error?: { message?: unknown; code?: unknown } } } }).response;
  const payload = response?.data?.error;
  const message = payload?.message;
  const code = payload?.code;
  const text = Array.isArray(message) ? message.join(' ') : String(message ?? '');
  return code === 'EMAIL_NOT_VERIFIED' || text.includes('EMAIL_NOT_VERIFIED');
}

export default function LoginPage() {
  const { user, ready, login, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [needsVerify, setNeedsVerify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleClientId, setGoogleClientId] = useState(getStaticGoogleClientId());
  const gsiRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (ready && user) navigate(getHomePathForRole(user.role), { replace: true });
  }, [ready, user, navigate]);

  const continueToVerify = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    try {
      sessionStorage.setItem(
        PENDING_ONBOARDING_KEY,
        JSON.stringify({
          email: normalizedEmail,
          entryPoint: 'email',
          awaitingVerification: true,
        }),
      );
    } catch {
      // ignore storage failures
    }
    try {
      await post('/auth/resend-verification', { email: normalizedEmail });
    } catch {
      // still allow entering a previously sent code
    }
    navigate('/onboarding', { replace: true });
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErr(null);
    setNeedsVerify(false);
    setBusy(true);
    try {
      for (let attempt = 0; attempt <= LOGIN_429_RETRIES; attempt += 1) {
        try {
          await login(email, password);
          return;
        } catch (error: unknown) {
          if (isEmailNotVerified(error)) {
            setNeedsVerify(true);
            setErr('Verify your email before signing in.');
            return;
          }
          if (isTooManyRequestsError(error) && attempt < LOGIN_429_RETRIES) {
            setErr(LOGIN_BUSY_MESSAGE);
            const waitMs = Math.min(Math.max(retryAfterDelayMs(error), 1000), 10_000);
            await sleep(waitMs);
            continue;
          }
          if (isTooManyRequestsError(error) || isRequestTimeoutError(error)) {
            setErr(LOGIN_BUSY_MESSAGE);
            return;
          }
          setErr(apiErrorMessage(error) || 'Login failed');
          return;
        }
      }
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (googleClientId || !ready) return;
    let active = true;
    void resolveGoogleClientId().then((clientId) => {
      if (active && clientId) {
        setGoogleClientId(clientId);
      }
    });
    return () => {
      active = false;
    };
  }, [googleClientId, ready]);

  useEffect(() => {
    if (!googleClientId || !gsiRef.current) return;
    let stopObserving = () => {};
    const renderGoogleButton = () => {
      const google = (window as any).google;
      if (!google?.accounts?.id || !gsiRef.current) return;
      gsiRef.current.replaceChildren();
      google.accounts.id.renderButton(gsiRef.current, {
        theme: 'outline',
        size: 'large',
        width: getGoogleButtonWidth(gsiRef.current, GOOGLE_BUTTON_MAX_WIDTH),
        text: 'continue_with',
      });
    };

    const init = () => {
      const google = (window as any).google;
      if (!google?.accounts?.id) return;
      google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (resp: { credential: string }) => {
          setErr(null);
          setNeedsVerify(false);
          setBusy(true);
          try {
            const result = await loginWithGoogle(resp.credential);
            navigate(result.onboardingRequired ? '/onboarding?resume=1&from=google' : result.homePath, { replace: true });
          } catch (error: unknown) {
            if (isTooManyRequestsError(error) || isRequestTimeoutError(error)) {
              setErr(LOGIN_BUSY_MESSAGE);
            } else {
              setErr(apiErrorMessage(error) || 'Google sign-in failed');
            }
          } finally {
            setBusy(false);
          }
        },
      });
      renderGoogleButton();
      if (gsiRef.current) {
        stopObserving = observeGoogleButtonResize(gsiRef.current, renderGoogleButton);
      }
    };

    if ((window as any).google?.accounts?.id) {
      init();
      return () => stopObserving();
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = init;
    document.body.appendChild(script);
    return () => {
      stopObserving();
    };
  }, [googleClientId, loginWithGoogle, navigate]);

  if (!ready) {
    return (
      <div className="edvera-auth edvera-auth--center">
        <span className="edvera-auth__status">Loading…</span>
      </div>
    );
  }

  return (
    <AuthShell
      description="Sign in to continue."
      eyebrow="Welcome Back"
      title="Sign in to Vedora"
      footer={
        <>
          <Link className="edvera-auth__link-button" to="/onboarding">
            Start setup
          </Link>
          <Link className="edvera-auth__subtle-link" to="/forgot-password">
            Forgot your password?
          </Link>
        </>
      }
      hero={<LoginHero />}
    >
      <form className="edvera-auth__form" onSubmit={onSubmit}>
        <AuthField
          autoComplete="email"
          label="Email"
          placeholder="you@example.com"
          type="email"
          value={email}
          onChange={(value) => {
            setEmail(value);
            setNeedsVerify(false);
          }}
        />
        <AuthField
          autoComplete="current-password"
          label="Password"
          placeholder="Enter your password"
          type="password"
          value={password}
          onChange={setPassword}
        />

        {err ? <div className="edvera-auth__error">{err}</div> : null}

        {needsVerify ? (
          <button className="edvera-auth__button" disabled={busy || !email.trim()} onClick={() => void continueToVerify()} type="button">
            Enter verification code
            <Glyph.ChevronR />
          </button>
        ) : (
          <button className="edvera-auth__button" disabled={busy} type="submit">
            {busy ? 'Signing in…' : 'Sign in'}
            <Glyph.ChevronR />
          </button>
        )}
      </form>

      {googleClientId ? (
        <>
          <div className="edvera-auth__divider">
            <span>Or continue with Google</span>
          </div>
          <div className="edvera-auth__google" ref={gsiRef} />
        </>
      ) : null}
    </AuthShell>
  );
}

function LoginHero() {
  return (
    <>
      <div className="edvera-auth__brand">
        <Glyph.Logo accent="var(--auth-text)" />
        <span className="edvera-auth__badge">Workspace Access</span>
      </div>

      <div className="edvera-auth__headline">
        <span className="edvera-auth__eyebrow">Account Access</span>
        <h2>Sign in</h2>
      </div>

      <div className="edvera-auth__visual">
        <AuthHeroArtwork alt="Sunlit study desk with open mathematics notebook" />
      </div>
    </>
  );
}
