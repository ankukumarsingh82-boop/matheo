import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AuthLanding, AuthLoadingScreen } from '../components/auth/AuthLanding';
import {
  PasswordInput,
  VedoraAuthPage,
  VedoraBackButton,
  VedoraBrand,
  VedoraCta,
  VedoraError,
  VedoraField,
  VedoraFootnote,
  VedoraForm,
  VedoraHeading,
  VedoraInfo,
  VedoraTextLink,
} from '../components/auth/AuthGate';
import { clearPendingDraft, loadPendingDraft, savePendingDraft, type OnboardingRole } from '../components/auth/onboarding-draft';
import { getHomePathForRole, useAuth } from '../context/AuthContext';
import { get, patch, post, tokens } from '../lib/api';
import { buildIdentifierPayload, maskIdentifier } from '../lib/auth-identifier';
import { track } from '../lib/analytics';
import type { Lang } from '../lib/i18n';
import '../styles/auth.css';
import '../styles/onboarding.css';

type StepKey = 'account' | 'verify' | 'name' | 'password' | 'role';

type OnboardingSession = {
  currentStep: string;
  completedAt: string | null;
  draft?: Record<string, unknown> | null;
  entryPoint: string;
};

function normalizeRole(value: unknown): OnboardingRole {
  return value === 'TEACHER' ? 'TEACHER' : 'STUDENT';
}

function apiErrorMessage(error: any, fallback: string) {
  return error?.response?.data?.error?.message ?? error?.message ?? fallback;
}

function isMissingOnboardingRoute(error: any) {
  const url = String(error?.config?.url ?? '');
  return error?.response?.status === 404 && url.includes('/onboarding/');
}

function looksLikeMissingName(name: string | null | undefined) {
  const trimmed = name?.trim() ?? '';
  if (!trimmed) return true;
  return ['learner', 'student', 'user'].includes(trimmed.toLowerCase());
}

const DEFAULT_ONBOARDING_LANG: Lang = 'en';

function loggedOutOnboardingStart() {
  const pending = loadPendingDraft();
  const identifier = pending.email ?? '';
  let step: StepKey = 'account';
  if (pending.ticket) step = pending.name ? 'password' : 'name';
  else if (pending.awaitingVerification && identifier) step = 'verify';
  return {
    identifier,
    step,
    name: pending.name ?? '',
    role: normalizeRole(pending.role),
    ticket: pending.ticket ?? '',
  };
}

export default function OnboardingPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, ready, establishSession } = useAuth();
  const loggedOutStart = !tokens.get() ? loggedOutOnboardingStart() : null;
  const [booting, setBooting] = useState(!loggedOutStart);
  const [step, setStep] = useState<StepKey>(loggedOutStart?.step ?? 'account');
  const [identifier, setIdentifier] = useState(loggedOutStart?.identifier ?? '');
  const [ticket, setTicket] = useState(loggedOutStart?.ticket ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<OnboardingRole>(loggedOutStart?.role ?? 'STUDENT');
  const [name, setName] = useState(loggedOutStart?.name ?? '');
  const flowLang = DEFAULT_ONBOARDING_LANG;

  useEffect(() => {
    let active = true;

    const boot = async () => {
      const pending = loadPendingDraft();
      if (!active || !ready) return;

      const pendingIdentifier = pending.email ?? '';
      setIdentifier(pendingIdentifier);
      setName(pending.name ?? '');
      setRole(normalizeRole(pending.role));
      setTicket(pending.ticket ?? '');

      if (!user) {
        if (pending.ticket) {
          setStep(pending.name ? 'password' : 'name');
        } else if (pending.awaitingVerification && pendingIdentifier) {
          setStep('verify');
        } else {
          setStep('account');
        }
        setBooting(false);
        return;
      }

      const session = await get<OnboardingSession | null>('/onboarding/session').catch(() => null);
      if (!active) return;

      if (session?.completedAt) {
        navigate(getHomePathForRole(user.role), { replace: true });
        return;
      }

      const draft = session?.draft && typeof session.draft === 'object'
        ? (session.draft as Record<string, unknown>)
        : {};
      const mergedName = typeof draft.name === 'string' && draft.name.trim()
        ? draft.name
        : (pending.name || user.name || '');
      setName(mergedName);
      setRole(normalizeRole(draft.role ?? pending.role));

      if (looksLikeMissingName(mergedName) || session?.currentStep === 'profile') {
        setStep('name');
      } else {
        setStep('role');
      }
      setBooting(false);
    };

    void boot();
    return () => {
      active = false;
    };
  }, [navigate, ready, user]);

  useEffect(() => {
    if (booting || !ready) return;
    track('onboarding.step.view', {
      step,
      entryPoint: params.get('from') ?? loadPendingDraft().entryPoint ?? 'email',
      resume: params.get('resume') === '1',
      authenticated: !!user,
    });
  }, [booting, params, ready, step, user]);

  async function persistSession(partial: { currentStep?: string; screensViewed?: string[]; draft?: Record<string, unknown> }) {
    if (!user) return;
    try {
      await patch('/onboarding/session', {
        entryPoint: params.get('from') ?? loadPendingDraft().entryPoint ?? 'email',
        ...partial,
      });
    } catch (error) {
      if (isMissingOnboardingRoute(error)) return;
      throw error;
    }
  }

  async function completeOnboarding(nextRole: OnboardingRole, nextName: string) {
    try {
      await post('/onboarding/complete', {
        name: nextName.trim(),
        role: nextRole,
        language: flowLang,
      });
      return;
    } catch (error) {
      if (!isMissingOnboardingRoute(error)) throw error;
    }
    await patch('/users/me', { name: nextName.trim(), role: nextRole });
  }

  const stepHero =
    step === 'verify'
      ? {
          title: 'Verify your email',
          subtitle: `Enter the 6-digit code we sent to ${maskIdentifier('email', identifier)}.`,
        }
      : step === 'name'
        ? { title: 'What’s your name?', subtitle: 'This is how your name appears in class.' }
        : step === 'password'
          ? { title: 'Create a password', subtitle: 'Use at least 8 characters.' }
          : { title: 'How will you use Vedora?', subtitle: 'Choose the account type.' };

  if (!ready || booting) return <AuthLoadingScreen />;

  if (!user && step === 'account') {
    return (
      <AuthLanding
        tab="signup"
        onTabChange={(tab) => {
          if (tab === 'signin') navigate('/login');
        }}
        onSignupOtpSent={() => {
          const pending = loadPendingDraft();
          setIdentifier(pending.email || identifier);
          setStep('verify');
        }}
      />
    );
  }

  return (
    <VedoraAuthPage heroSubtitle={stepHero.subtitle} heroTitle={stepHero.title}>
      {step === 'verify' && (
        <VerifyStep
          identifier={identifier}
          onBack={() => {
            savePendingDraft({ awaitingVerification: false, ticket: undefined });
            setTicket('');
            setStep('account');
          }}
          onResend={async () => {
            await post('/auth/request-signup-otp', buildIdentifierPayload('email', identifier));
            track('onboarding.identifier.otp_resent', { channel: 'email' });
          }}
          onVerify={async (code) => {
            const payload = buildIdentifierPayload('email', identifier);
            const result = await post<{ ok: boolean; ticket: string }>('/auth/verify-signup-otp', {
              ...payload,
              code,
            });
            track('onboarding.identifier.verified', { channel: 'email' });
            setTicket(result.ticket);
            savePendingDraft({
              ...payload,
              channel: 'email',
              ticket: result.ticket,
              awaitingVerification: false,
            });
            setStep('name');
          }}
        />
      )}

      {step === 'name' && (
        <NameStep
          name={name}
          onBack={user ? undefined : () => setStep('verify')}
          onChange={setName}
          onNext={async () => {
            const nextName = name.trim();
            if (!nextName) throw new Error('Please enter your name.');
            savePendingDraft({ name: nextName });
            if (user) {
              await persistSession({
                currentStep: 'role',
                screensViewed: ['name', 'role'],
                draft: { name: nextName },
              });
              setStep('role');
              return;
            }
            setStep('password');
          }}
        />
      )}

      {step === 'password' && !user && (
        <PasswordStep
          confirmPassword={confirmPassword}
          password={password}
          showPassword={showPassword}
          onBack={() => setStep('name')}
          onConfirmChange={setConfirmPassword}
          onPasswordChange={setPassword}
          onToggleShow={() => setShowPassword((value) => !value)}
          onNext={async () => {
            if (password.length < 8) throw new Error('Password must be at least 8 characters.');
            if (password !== confirmPassword) throw new Error('Passwords do not match.');
            const currentTicket = ticket || loadPendingDraft().ticket;
            if (!currentTicket) throw new Error('Signup session expired — verify again.');
            const result = await post<{ accessToken: string; refreshToken: string }>('/auth/finish-signup', {
              ticket: currentTicket,
              name: name.trim(),
              password,
            });
            track('onboarding.account.created', { method: 'email' });
            await establishSession(result.accessToken, result.refreshToken);
            savePendingDraft({ awaitingVerification: false, ticket: undefined, name: name.trim() });
            setStep('role');
          }}
        />
      )}

      {step === 'role' && (
        <RoleStep
          role={role}
          onBack={user && params.get('from') === 'google' ? undefined : () => {
            if (user) setStep('name');
            else setStep('password');
          }}
          onChange={setRole}
          onNext={async () => {
            const nextName = name.trim() || user?.name || '';
            if (!nextName) {
              setStep('name');
              throw new Error('Please enter your name.');
            }
            track('onboarding.step.complete', { step: 'role', role });
            savePendingDraft({ role, name: nextName, language: flowLang });
            await completeOnboarding(role, nextName);
            track('onboarding.complete', { role, language: flowLang });
            clearPendingDraft();
            localStorage.setItem('mathema.lang', flowLang);
            const access = tokens.get();
            const refresh = tokens.getRefresh();
            if (access && refresh) {
              await establishSession(access, refresh);
            }
            navigate(role === 'TEACHER' ? '/app/teacher' : '/app', { replace: true });
          }}
        />
      )}
    </VedoraAuthPage>
  );
}

function VerifyStep({
  identifier,
  onBack,
  onVerify,
  onResend,
}: {
  identifier: string;
  onBack: () => void;
  onVerify: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  return (
    <>
      <div className="vedora-gate__top">
        <VedoraBrand />
        <VedoraBackButton onClick={onBack}>Change email</VedoraBackButton>
        <VedoraHeading
          subtitle={`Enter the 6-digit code we sent to ${maskIdentifier('email', identifier)}.`}
          title="Verify your email"
        />
      </div>
      <VedoraForm
        onSubmit={async (event) => {
          event.preventDefault();
          setErr(null);
          setInfo(null);
          setBusy(true);
          try {
            await onVerify(code);
          } catch (error: any) {
            setErr(apiErrorMessage(error, 'Verification failed'));
          } finally {
            setBusy(false);
          }
        }}
      >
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
        <VedoraError>{err}</VedoraError>
        <VedoraInfo>{info}</VedoraInfo>
        <VedoraCta busy={busy} disabled={code.length !== 6}>
          {busy ? 'Verifying…' : 'Verify code'}
        </VedoraCta>
        <div className="vedora-gate__alt">
          <VedoraTextLink
            onClick={async () => {
              if (resending || cooldown > 0) return;
              setErr(null);
              setInfo(null);
              setResending(true);
              try {
                await onResend();
                setCooldown(45);
                setInfo('A new code was sent.');
              } catch (error: any) {
                setErr(apiErrorMessage(error, 'Could not resend code'));
              } finally {
                setResending(false);
              }
            }}
          >
            {cooldown > 0 ? `Resend code (${cooldown}s)` : 'Resend code'}
          </VedoraTextLink>
        </div>
        <VedoraFootnote>
          Already have an account? <VedoraTextLink to="/login">Sign in</VedoraTextLink>
        </VedoraFootnote>
      </VedoraForm>
    </>
  );
}

function NameStep({
  name,
  onChange,
  onBack,
  onNext,
}: {
  name: string;
  onChange: (value: string) => void;
  onBack?: () => void;
  onNext: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  return (
    <>
      <div className="vedora-gate__top">
        <VedoraBrand />
        {onBack ? <VedoraBackButton onClick={onBack} /> : null}
        <VedoraHeading subtitle="This is how your name appears in class." title="What’s your name?" />
      </div>
      <VedoraForm
        onSubmit={async (event) => {
          event.preventDefault();
          if (!name.trim()) {
            setErr('Please enter your name.');
            return;
          }
          setErr(null);
          setBusy(true);
          try {
            await onNext();
          } catch (error: any) {
            setErr(apiErrorMessage(error, 'Could not save your name'));
          } finally {
            setBusy(false);
          }
        }}
      >
        <VedoraField label="Your name">
          <input
            autoComplete="name"
            onChange={(event) => onChange(event.target.value)}
            placeholder="Your full name"
            type="text"
            value={name}
          />
        </VedoraField>
        <VedoraError>{err}</VedoraError>
        <VedoraCta busy={busy}>{busy ? 'Saving…' : 'Continue'}</VedoraCta>
      </VedoraForm>
    </>
  );
}

function PasswordStep({
  password,
  confirmPassword,
  showPassword,
  onPasswordChange,
  onConfirmChange,
  onToggleShow,
  onBack,
  onNext,
}: {
  password: string;
  confirmPassword: string;
  showPassword: boolean;
  onPasswordChange: (value: string) => void;
  onConfirmChange: (value: string) => void;
  onToggleShow: () => void;
  onBack: () => void;
  onNext: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  return (
    <>
      <div className="vedora-gate__top">
        <VedoraBrand />
        <VedoraBackButton onClick={onBack} />
        <VedoraHeading subtitle="Use at least 8 characters." title="Create a password" />
      </div>
      <VedoraForm
        onSubmit={async (event) => {
          event.preventDefault();
          setErr(null);
          setBusy(true);
          try {
            await onNext();
          } catch (error: any) {
            setErr(apiErrorMessage(error, 'Could not create account'));
          } finally {
            setBusy(false);
          }
        }}
      >
        <VedoraField label="Password">
          <PasswordInput
            autoComplete="new-password"
            onChange={onPasswordChange}
            onToggle={onToggleShow}
            placeholder="At least 8 characters"
            shown={showPassword}
            value={password}
          />
        </VedoraField>
        <VedoraField label="Confirm password">
          <input
            autoComplete="new-password"
            onChange={(event) => onConfirmChange(event.target.value)}
            placeholder="Re-enter password"
            type={showPassword ? 'text' : 'password'}
            value={confirmPassword}
          />
        </VedoraField>
        <VedoraError>{err}</VedoraError>
        <VedoraCta busy={busy}>{busy ? 'Creating account…' : 'Continue'}</VedoraCta>
      </VedoraForm>
    </>
  );
}

function RoleStep({
  role,
  onChange,
  onBack,
  onNext,
}: {
  role: OnboardingRole;
  onChange: (value: OnboardingRole) => void;
  onBack?: () => void;
  onNext: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const options: Array<{ id: OnboardingRole; label: string; sub: string }> = [
    { id: 'STUDENT', label: 'Student', sub: 'Learn, practice, and track progress.' },
    { id: 'TEACHER', label: 'Teacher', sub: 'Create classes and follow student work.' },
  ];

  return (
    <>
      <div className="vedora-gate__top">
        <VedoraBrand />
        {onBack ? <VedoraBackButton onClick={onBack} /> : null}
        <VedoraHeading subtitle="Choose the account type." title="How will you use Vedora?" />
      </div>
      <VedoraForm
        onSubmit={async (event) => {
          event.preventDefault();
          setErr(null);
          setBusy(true);
          try {
            await onNext();
          } catch (error: any) {
            setErr(apiErrorMessage(error, 'Could not finish setup'));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="vedora-gate__options">
          {options.map((option) => {
            const selected = role === option.id;
            return (
              <button
                className={`vedora-gate__option${selected ? ' is-selected' : ''}`}
                disabled={busy}
                key={option.id}
                onClick={() => onChange(option.id)}
                type="button"
              >
                <span>
                  <strong>{option.label}</strong>
                  <span>{option.sub}</span>
                </span>
              </button>
            );
          })}
        </div>
        <VedoraError>{err}</VedoraError>
        <VedoraCta busy={busy}>{busy ? 'Saving…' : 'Open Vedora'}</VedoraCta>
      </VedoraForm>
    </>
  );
}
