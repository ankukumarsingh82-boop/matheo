import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { post } from '../lib/api';
import { track } from '../lib/analytics';
import { useAuth } from '../context/AuthContext';
import { useT } from '../lib/i18n';
import { AuthShell } from './LoginPage';

export default function VerifyEmailPage() {
  const { t } = useT();
  const { establishSession } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const email = params.get('email')?.trim().toLowerCase() ?? '';
  const sent = params.get('sent') === '1';
  const next = params.get('next') ?? '/onboarding?resume=1';
  const [status, setStatus] = useState<'pending' | 'verifying' | 'success' | 'failed'>(
    token ? 'verifying' : sent ? 'pending' : 'failed',
  );
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (sent && email) {
      track('onboarding.verify.pending', { next });
    }
  }, [email, next, sent]);

  useEffect(() => {
    if (!token) return;
    post<{ accessToken: string; refreshToken: string }>('/auth/verify-email', { token })
      .then(async (result) => {
        track('onboarding.verify.complete', { next });
        await establishSession(result.accessToken, result.refreshToken);
        setStatus('success');
        navigate(next, { replace: true });
      })
      .catch(() => {
        track('onboarding.verify.failed', { next });
        setStatus('failed');
      });
  }, [establishSession, navigate, next, token]);

  const onResend = async () => {
    if (!email || busy) return;
    setBusy(true);
    try {
      await post('/auth/resend-verification', { email });
      track('onboarding.verify.resent', { next });
      setResent(true);
    } finally {
      setBusy(false);
    }
  };

  const tone = status === 'success' ? '#5A8A45' : status === 'failed' ? '#C25E2E' : '#5C6B85';
  const msg =
    status === 'pending'
      ? t('verify.pending')
      : status === 'verifying'
        ? t('verify.verifying')
        : status === 'success'
          ? t('verify.success')
          : t('verify.failed');
  const hint =
    status === 'pending'
      ? t('verify.pendingHint', { email })
      : resent
        ? t('settings.verification.sent')
        : '';

  return (
    <AuthShell title={t('verify.title')} subtitle={t('app.brand')}>
      <div style={{ padding: 14, fontSize: 13, color: tone, backgroundColor: `${tone}15`, borderRadius: 4, marginBottom: 14 }}>
        {msg}
      </div>
      {hint && (
        <div style={{ marginTop: -4, marginBottom: 14, fontSize: 12, color: '#5C6B85' }}>
          {hint}
        </div>
      )}
      {(status === 'pending' || status === 'failed') && email && (
        <button
          type="button"
          onClick={onResend}
          disabled={busy || resent}
          style={{
            padding: '10px 14px',
            borderRadius: 4,
            border: '1px solid #14285033',
            backgroundColor: 'transparent',
            color: '#142850',
            fontSize: 13,
            fontWeight: 600,
            cursor: busy || resent ? 'default' : 'pointer',
            opacity: busy || resent ? 0.6 : 1,
          }}
        >
          {resent ? t('settings.verification.sent') : t('settings.verification.send')}
        </button>
      )}
      {status !== 'verifying' && (
        <div style={{ textAlign: 'center', marginTop: 14 }}>
          <Link to={next.startsWith('/onboarding') ? '/onboarding' : '/login'} style={{ color: '#142850', fontWeight: 600, fontSize: 13 }}>
            {next.startsWith('/onboarding') ? 'Back to setup' : t('verify.goLogin')}
          </Link>
        </div>
      )}
    </AuthShell>
  );
}
