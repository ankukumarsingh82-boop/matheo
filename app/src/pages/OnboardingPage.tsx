import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { get, patch, post, tokens } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { track } from '../lib/analytics';
import { getStaticGoogleClientId, resolveGoogleClientId } from '../lib/google-client-id';
import { useT, Lang } from '../lib/i18n';
import type { GradeLevel } from '../lib/queries';
import { Glyph } from '../components/onboarding/Glyph';
import '../styles/onboarding.css';

const PENDING_ONBOARDING_KEY = 'mathema.onboarding.pending';

type StepKey = 'welcome' | 'account' | 'role' | 'profile';
type Role = 'STUDENT' | 'PARENT' | 'TEACHER';
type GradeId = GradeLevel;
type ExamPresetKey = 'cbse10' | 'cbse12' | 'jee' | 'neet' | 'custom';

type OnboardingSession = {
  currentStep: string;
  completedAt: string | null;
  draft?: Record<string, unknown> | null;
  entryPoint: string;
};

type PendingOnboardingDraft = {
  email?: string;
  role?: Role;
  name?: string;
  grade?: GradeId;
  examDate?: string;
  examPreset?: ExamPresetKey;
  language?: Lang;
  entryPoint?: string;
};

function apiErrorMessage(error: any, fallback: string) {
  return error?.response?.data?.error?.message ?? error?.message ?? fallback;
}

function isMissingOnboardingRoute(error: any) {
  const url = String(error?.config?.url ?? '');
  return error?.response?.status === 404 && url.includes('/onboarding/');
}

function isLegacyTargetUpdateFailure(error: any) {
  const url = String(error?.config?.url ?? '');
  const status = Number(error?.response?.status ?? 0);
  return url.includes('/users/me/target') && (status === 404 || status >= 500);
}

const GRADE_OPTIONS: Array<{ id: GradeId; label: string }> = [
  { id: 'CLASS_7', label: 'Class 7' },
  { id: 'CLASS_8', label: 'Class 8' },
  { id: 'CLASS_9', label: 'Class 9' },
  { id: 'CLASS_10', label: 'Class 10' },
  { id: 'CLASS_11', label: 'Class 11' },
  { id: 'CLASS_12', label: 'Class 12' },
];

const EXAM_PRESETS: Record<ExamPresetKey, { label: string; date: string }> = {
  cbse10: { label: 'CBSE Class 10 Board', date: '2027-02-14' },
  cbse12: { label: 'CBSE Class 12 Board', date: '2027-03-15' },
  jee: { label: 'JEE Main', date: '2027-05-10' },
  neet: { label: 'NEET', date: '2027-04-20' },
  custom: { label: 'Custom date', date: '2027-02-14' },
};

function loadPendingDraft(): PendingOnboardingDraft {
  try {
    const raw = sessionStorage.getItem(PENDING_ONBOARDING_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PendingOnboardingDraft;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function savePendingDraft(next: PendingOnboardingDraft) {
  try {
    sessionStorage.setItem(PENDING_ONBOARDING_KEY, JSON.stringify(next));
  } catch {
    return;
  }
}

function clearPendingDraft() {
  try {
    sessionStorage.removeItem(PENDING_ONBOARDING_KEY);
  } catch {
    return;
  }
}

function mapSessionStep(step: string | null | undefined): StepKey {
  if (step === 'profile') return 'profile';
  if (step === 'role') return 'role';
  return 'role';
}

function normalizeLang(value: string | null | undefined): Lang {
  return value === 'hi' ? value : 'en';
}

function daysUntil(date: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  return Math.max(0, Math.ceil((target.getTime() - today.getTime()) / 86400000));
}

export default function OnboardingPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, ready, establishSession, loginWithGoogle } = useAuth();
  const { lang, setLang } = useT();
  const [booting, setBooting] = useState(true);
  const [step, setStep] = useState<StepKey>('welcome');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState<Role>('STUDENT');
  const [name, setName] = useState('');
  const [grade, setGrade] = useState<GradeId>('CLASS_11');
  const [examPreset, setExamPreset] = useState<ExamPresetKey>('jee');
  const [examDate, setExamDate] = useState(EXAM_PRESETS.jee.date);
  const [flowLang, setFlowLang] = useState<Lang>(lang);

  useEffect(() => {
    let active = true;

    const boot = async () => {
      const pending = loadPendingDraft();
      if (!active) return;

      if (!ready) {
        return;
      }

      setFlowLang(normalizeLang(pending.language ?? localStorage.getItem('mathema.lang') ?? lang));
      setEmail(pending.email ?? '');
      setName(pending.name ?? '');
      setRole(pending.role ?? 'STUDENT');
      setGrade(pending.grade ?? 'CLASS_11');
      setExamPreset(pending.examPreset ?? 'jee');
      setExamDate(pending.examDate ?? EXAM_PRESETS[pending.examPreset ?? 'jee'].date);

      if (!user) {
        setStep('welcome');
        setBooting(false);
        return;
      }

      const session = await get<OnboardingSession | null>('/onboarding/session').catch(() => null);
      if (!active) return;

      if (session?.completedAt) {
        navigate('/app', { replace: true });
        return;
      }

      const draft = session?.draft && typeof session.draft === 'object'
        ? (session.draft as Record<string, unknown>)
        : {};
      const merged = { ...pending, ...draft };
      const mergedRecord = merged as Record<string, unknown>;

      setName(typeof mergedRecord.name === 'string' ? mergedRecord.name : (user.name ?? pending.name ?? ''));
      setRole((mergedRecord.role as Role | undefined) ?? 'STUDENT');
      setGrade((mergedRecord.gradeLevel as GradeId | undefined) ?? pending.grade ?? 'CLASS_11');
      setExamDate(
        typeof mergedRecord.examDate === 'string'
          ? mergedRecord.examDate.slice(0, 10)
          : (pending.examDate ?? EXAM_PRESETS[pending.examPreset ?? 'jee'].date),
      );
      setFlowLang(normalizeLang((mergedRecord.language as string | undefined) ?? pending.language ?? localStorage.getItem('mathema.lang') ?? lang));
      setStep(mapSessionStep(session?.currentStep));
      setBooting(false);
    };

    void boot();

    return () => {
      active = false;
    };
  }, [lang, navigate, ready, user]);

  useEffect(() => {
    if (booting || !ready) {
      return;
    }
    track('onboarding.step.view', {
      step,
      entryPoint: params.get('from') ?? loadPendingDraft().entryPoint ?? 'email',
      resume: params.get('resume') === '1',
      authenticated: !!user,
    });
  }, [booting, params, ready, step, user]);

  const copy = useMemo(() => {
    const languageName = flowLang === 'hi' ? 'Hindi' : 'English';
    return {
      welcomeEyebrow: flowLang === 'hi' ? 'शुरुआत' : 'Fast setup',
      welcomeTitle:
        flowLang === 'hi'
          ? 'पहले पाँच मिनट में शुरू करें।'
          : 'Get to value in five minutes.',
      welcomeBody:
        flowLang === 'hi'
          ? 'खाता बनाएं और अपना पहला अध्ययन पथ तुरंत शुरू करें।'
          : 'Create your account and start learning without the long quiz upfront.',
      languageCaption: `Interface language: ${languageName}`,
      roleTitle: flowLang === 'hi' ? 'आप EdVera का उपयोग किस तरह करेंगे?' : 'How will you use EdVera?',
      profileTitle: flowLang === 'hi' ? 'मूल प्रोफ़ाइल पूरा करें' : 'Finish the basics',
      finish: flowLang === 'hi' ? 'EdVera खोलें' : 'Open EdVera',
    };
  }, [flowLang]);

  function persistDraft(partial: PendingOnboardingDraft) {
    const next = {
      ...loadPendingDraft(),
      ...partial,
      language: flowLang,
    };
    savePendingDraft(next);
  }

  async function persistSession(partial: { currentStep?: string; screensViewed?: string[]; draft?: Record<string, unknown> }) {
    if (!user) return;
    try {
      await patch('/onboarding/session', {
        entryPoint: params.get('from') ?? loadPendingDraft().entryPoint ?? 'email',
        ...partial,
      });
    } catch (error) {
      if (isMissingOnboardingRoute(error)) {
        return;
      }
      throw error;
    }
  }

  async function completeOnboarding() {
    try {
      await post('/onboarding/complete', {
        name: name.trim(),
        role,
        ...(role === 'STUDENT' ? { gradeLevel: grade, examDate } : {}),
        language: flowLang,
      });
      return;
    } catch (error) {
      if (!isMissingOnboardingRoute(error)) {
        throw error;
      }
    }

    await patch('/users/me', {
      name: name.trim(),
      ...(role === 'STUDENT' ? { gradeLevel: grade } : {}),
    });

    if (role === 'STUDENT') {
      try {
        await patch('/users/me/target', { examDate });
      } catch (error) {
        if (!isLegacyTargetUpdateFailure(error)) {
          throw error;
        }
      }
    }
  }

  async function handleEmailSignup() {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail.includes('@')) {
      throw new Error('Enter a valid email address.');
    }
    if (password.length < 8) {
      throw new Error('Password must be at least 8 characters.');
    }
    if (password !== confirmPassword) {
      throw new Error('Passwords do not match.');
    }

    const fallbackName = normalizedEmail.split('@')[0]?.slice(0, 40) || 'Student';
    const result = await post<{ accessToken: string; refreshToken: string }>('/auth/register', {
      email: normalizedEmail,
      password,
      name: fallbackName,
      role: 'STUDENT',
    });
    track('onboarding.account.created', { method: 'email' });

    persistDraft({
      email: normalizedEmail,
      entryPoint: 'email',
    });

    await establishSession(result.accessToken, result.refreshToken);
    navigate('/onboarding?resume=1', { replace: true });
  }

  async function handleGoogleSignup(idToken: string) {
    const result = await loginWithGoogle(idToken);
    if (result.isNewUser) {
      track('onboarding.account.created', { method: 'google' });
    }
    if (result.onboardingRequired) {
      persistDraft({ entryPoint: 'google' });
      navigate('/onboarding?resume=1&from=google', { replace: true });
      return;
    }
    clearPendingDraft();
    navigate('/app', { replace: true });
  }

  if (!ready || booting) {
    return (
      <div className="mathema-app" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span className="caption">Loading…</span>
      </div>
    );
  }

  return (
    <div className="mathema-app">
      <div className="mathema-viewport">
        <div className="mathema-phone">
          {step === 'welcome' && (
            <WelcomeScreen
              body={copy.welcomeBody}
              eyebrow={copy.welcomeEyebrow}
              languageCaption={copy.languageCaption}
              onNext={() => setStep('account')}
              title={copy.welcomeTitle}
            />
          )}
          {step === 'account' && (
            <AccountScreen
              confirmPassword={confirmPassword}
              email={email}
              flowLang={flowLang}
              onEmailChange={setEmail}
              onLangChange={setFlowLang}
              onPasswordChange={setPassword}
              onConfirmPasswordChange={setConfirmPassword}
              onGoogleSignIn={handleGoogleSignup}
              onSubmit={handleEmailSignup}
              password={password}
            />
          )}
          {step === 'role' && (
            <RoleScreen
              role={role}
              onRoleChange={setRole}
              onBack={user ? undefined : () => setStep('account')}
              onNext={async () => {
                track('onboarding.step.complete', { step: 'role', role });
                persistDraft({ role });
                await persistSession({
                  currentStep: 'profile',
                  screensViewed: ['role', 'profile'],
                  draft: { role, language: flowLang },
                });
                setStep('profile');
              }}
              title={copy.roleTitle}
            />
          )}
          {step === 'profile' && (
            <ProfileScreen
              examDate={examDate}
              examPreset={examPreset}
              flowLang={flowLang}
              grade={grade}
              name={name}
              onBack={() => setStep('role')}
              onExamDateChange={setExamDate}
              onExamPresetChange={(preset) => {
                setExamPreset(preset);
                if (preset !== 'custom') {
                  setExamDate(EXAM_PRESETS[preset].date);
                }
              }}
              onFinish={async () => {
                const access = tokens.get();
                const refresh = tokens.getRefresh();
                persistDraft({
                  name,
                  role,
                  grade,
                  examDate,
                  examPreset,
                  language: flowLang,
                });
                await completeOnboarding();
                track('onboarding.complete', {
                  role,
                  language: flowLang,
                  gradeLevel: role === 'STUDENT' ? grade : null,
                });
                clearPendingDraft();
                if (flowLang !== lang) {
                  setLang(flowLang);
                } else {
                  localStorage.setItem('mathema.lang', flowLang);
                }
                if (access && refresh) {
                  await establishSession(access, refresh);
                }
                navigate('/app', { replace: true });
              }}
              onGradeChange={setGrade}
              onLangChange={setFlowLang}
              onNameChange={setName}
              role={role}
              title={copy.profileTitle}
              finishLabel={copy.finish}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function WelcomeScreen({
  eyebrow,
  title,
  body,
  languageCaption,
  onNext,
}: {
  eyebrow: string;
  title: string;
  body: string;
  languageCaption: string;
  onNext: () => void;
}) {
  return (
    <div className="screen">
      <div style={{ padding: '20px 24px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Glyph.Logo accent="var(--p-ink)" />
        <span className="caption" style={{ fontFamily: 'var(--font-mono)', fontSize: 11, letterSpacing: '0.1em' }}>NCERT · 7–12</span>
      </div>
      <div className="screen-body" style={{ paddingTop: 28, gap: 24 }}>
        <div className="hero-glyph">
          <div className="grid-bg" />
          <div style={{ position: 'absolute', inset: 0, padding: '20px 24px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, letterSpacing: '0.12em', opacity: 0.8 }}>FAST PATH</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, opacity: 0.6 }}>~5 min</span>
            </div>
            <div style={{ flex: 1, marginTop: -8 }}>
              <Glyph.WelcomeHero accent="#fff" />
            </div>
          </div>
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
          <span className="eyebrow">{eyebrow}</span>
          <h1 className="display" style={{ marginTop: 10 }}>{title}</h1>
          <p className="subtitle" style={{ maxWidth: 320 }}>{body}</p>
          <p className="caption" style={{ marginTop: 10 }}>{languageCaption}</p>
        </div>
      </div>
      <div className="screen-foot">
        <button className="btn" onClick={onNext}>
          Continue
          <Glyph.ChevronR />
        </button>
        <Link to="/login" className="btn text" style={{ textDecoration: 'none', justifyContent: 'center' }}>
          I already have an account
        </Link>
      </div>
    </div>
  );
}

function AccountScreen({
  email,
  password,
  confirmPassword,
  flowLang,
  onEmailChange,
  onPasswordChange,
  onConfirmPasswordChange,
  onLangChange,
  onSubmit,
  onGoogleSignIn,
}: {
  email: string;
  password: string;
  confirmPassword: string;
  flowLang: Lang;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
  onLangChange: (value: Lang) => void;
  onSubmit: () => Promise<void>;
  onGoogleSignIn: (idToken: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [googleClientId, setGoogleClientId] = useState(getStaticGoogleClientId());
  const gsiRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (googleClientId) return;
    let active = true;
    void resolveGoogleClientId().then((clientId) => {
      if (active && clientId) {
        setGoogleClientId(clientId);
      }
    });
    return () => {
      active = false;
    };
  }, [googleClientId]);

  useEffect(() => {
    if (!googleClientId || !gsiRef.current) return;
    const init = () => {
      const google = (window as any).google;
      if (!google?.accounts?.id) return;
      google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (resp: { credential: string }) => {
          setErr(null);
          setBusy(true);
          try {
            await onGoogleSignIn(resp.credential);
          } catch (error: any) {
            setErr(apiErrorMessage(error, 'Google sign-in failed'));
          } finally {
            setBusy(false);
          }
        },
      });
      google.accounts.id.renderButton(gsiRef.current, {
        theme: 'outline',
        size: 'large',
        width: 280,
        text: 'signup_with',
      });
    };

    if ((window as any).google?.accounts?.id) {
      init();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = init;
    document.body.appendChild(script);
  }, [googleClientId, onGoogleSignIn]);

  const strengthLabel = password.length >= 12 ? 'Strong' : password.length >= 8 ? 'Fair' : 'Weak';
  const strengthTone = password.length >= 12 ? '#5A8A45' : password.length >= 8 ? '#B07C2A' : '#C25E2E';

  return (
    <div className="screen">
      <TopScaffold step={0} total={3} showBack={false} />
      <div className="screen-body" style={{ gap: 20 }}>
        <div>
          <span className="eyebrow">Step 01 · Account</span>
          <h2 className="title" style={{ marginTop: 10 }}>Create your account</h2>
          <p className="subtitle">We only need your email and password to get you into the app.</p>
        </div>

        <LanguagePicker value={flowLang} onChange={onLangChange} />

        <div className="field">
          <label>Email</label>
          <input type="email" autoComplete="email" value={email} onChange={(e) => onEmailChange(e.target.value)} placeholder="you@example.com" />
        </div>
        <div className="field">
          <label>Password</label>
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => onPasswordChange(e.target.value)} placeholder="At least 8 characters" />
          <span className="caption" style={{ color: strengthTone, marginTop: 6 }}>{`Strength: ${strengthLabel}`}</span>
        </div>
        <div className="field">
          <label>Confirm password</label>
          <input type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => onConfirmPasswordChange(e.target.value)} placeholder="Re-enter password" />
        </div>

        {err && <div style={{ color: 'var(--p-danger)', fontSize: 13 }}>{err}</div>}

        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            setErr(null);
            setBusy(true);
            try {
              await onSubmit();
            } catch (error: any) {
              const message = apiErrorMessage(error, 'Could not create account');
              setErr(
                message === 'email already used'
                  ? 'That email already has an account. Sign in instead, or use Google if you created it there.'
                  : message,
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Working…' : 'Continue with email'}
          <Glyph.ChevronR />
        </button>

        {googleClientId && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
              <div style={{ flex: 1, height: 1, background: 'var(--p-border)' }} />
              <span className="caption" style={{ fontSize: 11 }}>OR</span>
              <div style={{ flex: 1, height: 1, background: 'var(--p-border)' }} />
            </div>
            <div ref={gsiRef} style={{ display: 'flex', justifyContent: 'center' }} />
          </>
        )}

        <div style={{ flex: 1 }} />

        <div style={{ textAlign: 'center', fontSize: 13, color: 'var(--p-muted)' }}>
          Already have an account?{' '}
          <button
            type="button"
            className="btn text"
            style={{ width: 'auto', padding: 0, display: 'inline-flex' }}
            onClick={() => navigate('/login')}
          >
            Sign in
          </button>
        </div>
      </div>
    </div>
  );
}

function RoleScreen({
  role,
  title,
  onRoleChange,
  onBack,
  onNext,
}: {
  role: Role;
  title: string;
  onRoleChange: (value: Role) => void;
  onBack?: () => void;
  onNext: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const options: Array<{ id: Role; label: string; sub: string; Icon: any }> = [
    { id: 'STUDENT', label: 'Student', sub: 'Learn, practice, and track progress.', Icon: Glyph.Person },
    { id: 'PARENT', label: 'Parent', sub: 'Create the account now and link your child later in settings.', Icon: Glyph.Parent },
    { id: 'TEACHER', label: 'Teacher', sub: 'Start solo now. Join an institute later from settings.', Icon: Glyph.Teacher },
  ];

  return (
    <div className="screen">
      <TopScaffold step={1} total={3} onBack={onBack} showBack={!!onBack} />
      <div className="screen-body" style={{ gap: 24 }}>
        <div>
          <span className="eyebrow">Step 02 · Role</span>
          <h2 className="title" style={{ marginTop: 10 }}>{title}</h2>
          <p className="subtitle">This only changes the app shape. Child linking and institute setup happen after you enter the app.</p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {options.map((option) => {
            const selected = role === option.id;
            const Icon = option.Icon;
            return (
              <button
                key={option.id}
                type="button"
                className={`option-card ${selected ? 'selected' : ''}`}
                disabled={busy}
                onClick={() => onRoleChange(option.id)}
              >
                <div style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: selected ? 'var(--p-surface)' : 'var(--p-surface-2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: selected ? 'var(--p-primary)' : 'var(--p-ink-2)',
                  flexShrink: 0,
                  border: selected ? '1.5px solid var(--p-primary)' : '1px solid var(--p-border)',
                }}>
                  <div style={{ width: 24, height: 24 }}><Icon accent="currentColor" /></div>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{option.label}</div>
                  <div style={{ fontSize: 13, color: 'var(--p-muted)', marginTop: 2 }}>{option.sub}</div>
                </div>
                <div className="check" style={{ width: 22, height: 22 }}>
                  {selected && <Glyph.Check accent="#fff" size={14} />}
                </div>
              </button>
            );
          })}
        </div>
      </div>
      <div className="screen-foot">
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onNext();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Saving…' : 'Continue'}
          <Glyph.ChevronR />
        </button>
      </div>
    </div>
  );
}

function ProfileScreen({
  role,
  title,
  name,
  grade,
  examPreset,
  examDate,
  flowLang,
  onNameChange,
  onGradeChange,
  onExamPresetChange,
  onExamDateChange,
  onLangChange,
  onBack,
  onFinish,
  finishLabel,
}: {
  role: Role;
  title: string;
  name: string;
  grade: GradeId;
  examPreset: ExamPresetKey;
  examDate: string;
  flowLang: Lang;
  onNameChange: (value: string) => void;
  onGradeChange: (value: GradeId) => void;
  onExamPresetChange: (value: ExamPresetKey) => void;
  onExamDateChange: (value: string) => void;
  onLangChange: (value: Lang) => void;
  onBack: () => void;
  onFinish: () => Promise<void>;
  finishLabel: string;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dDay = daysUntil(examDate);

  return (
    <div className="screen">
      <TopScaffold step={2} total={3} onBack={onBack} />
      <div className="screen-body" style={{ gap: 22 }}>
        <div>
          <span className="eyebrow">Step 03 · Basics</span>
          <h2 className="title" style={{ marginTop: 10 }}>{title}</h2>
          <p className="subtitle">We’ll keep the rest optional so you can start using the app right away.</p>
        </div>

        <div className="field">
          <label>Your name</label>
          <input value={name} onChange={(e) => onNameChange(e.target.value)} placeholder="Your full name" />
        </div>

        <LanguagePicker value={flowLang} onChange={onLangChange} />

        {role === 'STUDENT' && (
          <>
            <div className="field">
              <label>Class</label>
              <div className="grade-grid">
                {GRADE_OPTIONS.map((option) => (
                  <div key={option.id} className={`grade-pill ${grade === option.id ? 'selected' : ''}`} onClick={() => onGradeChange(option.id)}>
                    <span className="num">{option.label.replace('Class ', '')}</span>
                    <span className="lbl">CLASS</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="field">
              <label>Target exam</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {Object.entries(EXAM_PRESETS).map(([key, preset]) => {
                  const selected = examPreset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`option-card ${selected ? 'selected' : ''}`}
                      onClick={() => onExamPresetChange(key as ExamPresetKey)}
                      style={{ textAlign: 'left' }}
                    >
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 15.5, fontWeight: 600, color: 'var(--p-ink)' }}>{preset.label}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--p-muted)', marginTop: 2 }}>
                          {key === 'custom' ? 'Pick your own exam date.' : preset.date}
                        </div>
                      </div>
                      <div className="check">
                        {selected && <Glyph.Check accent="#fff" size={13} />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="field">
              <label>{examPreset === 'custom' ? 'Custom exam date' : 'Exam date'}</label>
              <input type="date" value={examDate} onChange={(e) => onExamDateChange(e.target.value)} />
              <span className="caption" style={{ marginTop: 6 }}>{`D-${dDay} until your exam`}</span>
            </div>
          </>
        )}

        {err && <div style={{ color: 'var(--p-danger)', fontSize: 13 }}>{err}</div>}
      </div>
      <div className="screen-foot">
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            if (!name.trim()) {
              setErr('Please enter your name.');
              return;
            }
            if (role === 'STUDENT' && !examDate) {
              setErr('Please choose your exam date.');
              return;
            }
            setErr(null);
            setBusy(true);
            try {
              await onFinish();
            } catch (error: any) {
              setErr(error?.response?.data?.error?.message ?? error?.message ?? 'Could not finish onboarding.');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Saving…' : finishLabel}
          <Glyph.ChevronR />
        </button>
      </div>
    </div>
  );
}

function LanguagePicker({ value, onChange }: { value: Lang; onChange: (value: Lang) => void }) {
  const options: Array<{ value: Lang; label: string; caption: string }> = [
    { value: 'en', label: 'English', caption: 'Default for NCERT content' },
    { value: 'hi', label: 'Hindi', caption: 'Useful for Hindi-first learners' },
  ];

  return (
    <div className="field">
      <label>Language</label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              className={`option-card ${selected ? 'selected' : ''}`}
              onClick={() => onChange(option.value)}
              style={{ textAlign: 'left' }}
            >
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 15.5, fontWeight: 600, color: 'var(--p-ink)' }}>{option.label}</div>
                <div style={{ fontSize: 12.5, color: 'var(--p-muted)', marginTop: 2 }}>{option.caption}</div>
              </div>
              <div className="check">
                {selected && <Glyph.Check accent="#fff" size={13} />}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TopScaffold({
  step,
  total,
  onBack,
  showBack = true,
}: {
  step: number;
  total: number;
  onBack?: () => void;
  showBack?: boolean;
}) {
  return (
    <>
      <div className="steps" style={{ marginTop: 8 }}>
        {Array.from({ length: total }).map((_, index) => (
          <div key={index} className={`dot ${index === step ? 'active' : index < step ? 'done' : ''}`} />
        ))}
      </div>
      <div className="top-bar">
        {showBack ? (
          <button className="back" onClick={onBack} aria-label="Back">
            <Glyph.ArrowL />
          </button>
        ) : (
          <div style={{ width: 36, height: 36 }} />
        )}
        <div />
      </div>
    </>
  );
}
