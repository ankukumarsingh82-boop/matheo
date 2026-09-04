import { FormEvent, useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { buildIdentifierPayload, isValidIdentifier } from '../../lib/auth-identifier';
import {
  apiErrorMessage,
  isRequestTimeoutError,
  isTooManyRequestsError,
  LOGIN_BUSY_MESSAGE,
  post,
  retryAfterDelayMs,
} from '../../lib/api';
import {
  IdentifierInput,
  PasswordInput,
  VedoraAuthPage,
  VedoraBrand,
  VedoraCta,
  VedoraError,
  VedoraField,
  VedoraFootnote,
  VedoraForm,
  VedoraHeading,
  VedoraTabs,
  VedoraTextLink,
} from './AuthGate';
import { GoogleContinue } from './GoogleContinue';
import { savePendingDraft } from './onboarding-draft';

const LOGIN_429_RETRIES = 2;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isEmailNotVerified(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const response = (error as { response?: { data?: { error?: { message?: unknown; code?: unknown } } } }).response;
  const payload = response?.data?.error;
  const code = String(payload?.code ?? '');
  const message = Array.isArray(payload?.message) ? payload.message.join(' ') : String(payload?.message ?? '');
  return `${code} ${message}`.includes('EMAIL_NOT_VERIFIED');
}

export function AuthLanding({
  tab,
  onTabChange,
  onSignupOtpSent,
}: {
  tab: 'signin' | 'signup';
  onTabChange: (tab: 'signin' | 'signup') => void;
  onSignupOtpSent?: () => void;
}) {
  const { login, loginWithOtp, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpMode, setOtpMode] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [needsVerify, setNeedsVerify] = useState(false);

  const heading = otpMode
    ? otpSent
      ? { title: 'Check your messages', subtitle: 'Enter the 6-digit code to sign in.' }
      : { title: 'Sign in with OTP', subtitle: 'We’ll send a one-time code to this email.' }
    : tab === 'signin'
      ? { title: 'Welcome back', subtitle: 'Sign in to pick up where you left off.' }
      : { title: 'Create your account', subtitle: 'Set up your workspace in under a minute.' };

  const onGoogle = useCallback(async (idToken: string) => {
    setErr(null);
    setBusy(true);
    try {
      const result = await loginWithGoogle(idToken);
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
  }, [loginWithGoogle, navigate]);

  const continueUnverified = async () => {
    if (!isValidIdentifier('email', identifier)) {
      setErr('Enter a valid email address.');
      return;
    }
    const payload = buildIdentifierPayload('email', identifier);
    setBusy(true);
    try {
      await post('/auth/request-signup-otp', payload);
      savePendingDraft({
        ...payload,
        channel: 'email',
        entryPoint: 'email',
        awaitingVerification: true,
      });
      if (onSignupOtpSent) onSignupOtpSent();
      else navigate('/onboarding');
    } catch (error: unknown) {
      setErr(apiErrorMessage(error) || 'Could not send a code');
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErr(null);
    setNeedsVerify(false);
    if (!isValidIdentifier('email', identifier)) {
      setErr('Enter a valid email address.');
      return;
    }
    const payload = buildIdentifierPayload('email', identifier);
    setBusy(true);
    try {
      if (tab === 'signup') {
        await post('/auth/request-signup-otp', payload);
        savePendingDraft({
          ...payload,
          channel: 'email',
          entryPoint: 'email',
          awaitingVerification: true,
        });
        if (onSignupOtpSent) onSignupOtpSent();
      else navigate('/onboarding');
        return;
      }

      if (otpMode && !otpSent) {
        await post('/auth/request-login-otp', payload);
        setOtpSent(true);
        return;
      }

      if (otpMode) {
        if (!/^\d{6}$/.test(code)) {
          setErr('Enter the 6-digit code.');
          return;
        }
        await loginWithOtp(payload, code);
        return;
      }

      for (let attempt = 0; attempt <= LOGIN_429_RETRIES; attempt += 1) {
        try {
          await login(payload, password);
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
    } catch (error: unknown) {
      if (isTooManyRequestsError(error) || isRequestTimeoutError(error)) {
        setErr(LOGIN_BUSY_MESSAGE);
      } else {
        setErr(apiErrorMessage(error) || (tab === 'signup' ? 'Could not send a code' : 'Login failed'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <VedoraAuthPage heroSubtitle={heading.subtitle} heroTitle={heading.title}>
      <div className="vedora-gate__top">
        <VedoraBrand />
        <VedoraTabs tab={tab} onChange={onTabChange} />
        <VedoraHeading subtitle={heading.subtitle} title={heading.title} />
      </div>

      <VedoraForm onSubmit={onSubmit}>
        <VedoraField label="Email">
          <IdentifierInput channel="email" onChange={(value) => { setIdentifier(value); setNeedsVerify(false); }} value={identifier} autoFocus />
        </VedoraField>

        {tab === 'signin' && !otpMode ? (
          <>
            <VedoraField label="Password">
              <PasswordInput
                onChange={setPassword}
                onToggle={() => setShowPassword((value) => !value)}
                shown={showPassword}
                value={password}
              />
            </VedoraField>
            <div className="vedora-gate__row-between">
              <VedoraTextLink to="/forgot-password">Forgot password?</VedoraTextLink>
            </div>
          </>
        ) : null}

        {tab === 'signin' && otpMode && otpSent ? (
          <VedoraField label="Verification code">
            <input
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              type="text"
              value={code}
            />
          </VedoraField>
        ) : null}

        <VedoraError>{err}</VedoraError>

        {needsVerify ? (
          <VedoraCta disabled={busy} onClick={() => void continueUnverified()} type="button">
            {busy ? 'Sending code…' : 'Enter verification code'}
          </VedoraCta>
        ) : (
          <VedoraCta busy={busy}>
            {busy
              ? (tab === 'signup' || otpMode ? 'Sending…' : 'Signing in…')
              : tab === 'signup'
                ? 'Continue'
                : otpMode
                  ? otpSent
                    ? 'Verify code'
                    : 'Send code'
                  : 'Sign in'}
          </VedoraCta>
        )}

        {tab === 'signin' && !needsVerify ? (
          <div className="vedora-gate__alt">
            {otpMode ? (
              <VedoraTextLink onClick={() => { setOtpMode(false); setOtpSent(false); setCode(''); setErr(null); }}>
                Sign in with password instead
              </VedoraTextLink>
            ) : (
              <VedoraTextLink onClick={() => { setOtpMode(true); setOtpSent(false); setErr(null); }}>
                Sign in with OTP instead
              </VedoraTextLink>
            )}
          </div>
        ) : null}

        <GoogleContinue disabled={busy} onCredential={onGoogle} onError={setErr} />

        <VedoraFootnote>
          {tab === 'signin' ? (
            <>
              New to Vedora?{' '}
              <VedoraTextLink onClick={() => onTabChange('signup')}>Create an account</VedoraTextLink>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <VedoraTextLink onClick={() => onTabChange('signin')}>Sign in</VedoraTextLink>
            </>
          )}
        </VedoraFootnote>
      </VedoraForm>
    </VedoraAuthPage>
  );
}

export function AuthLoadingScreen() {
  return (
    <VedoraAuthPage center heroTitle="Vedora">
      <div className="vedora-gate__status">Loading…</div>
    </VedoraAuthPage>
  );
}
