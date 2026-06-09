import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthField, AuthShell } from '../components/auth/AuthFrame';
import { post } from '../lib/api';
import { useT } from '../lib/i18n';
import '../styles/auth.css';

export default function ForgotPasswordPage() {
  const { t } = useT();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post('/auth/forgot-password', { email });
      setSent(true);
    } catch {
      // 백엔드는 항상 200 반환 — 여기 도달은 네트워크 오류일 때만.
      setSent(true);
    } finally { setBusy(false); }
  };

  return (
    <AuthShell
      description={t('forgot.hint')}
      eyebrow={t('app.brand')}
      title={t('forgot.title')}
    >
      {sent ? (
        <div className="edvera-auth__form">
          <div className="edvera-auth__success">{t('forgot.sent')}</div>
          <Link className="edvera-auth__link-button" to="/login">
            {t('forgot.backToLogin')}
          </Link>
        </div>
      ) : (
        <form className="edvera-auth__form" onSubmit={onSubmit}>
          <AuthField
            label={t('auth.email')}
            onChange={setEmail}
            placeholder="you@example.com"
            type="email"
            value={email}
          />
          <button className="edvera-auth__button" disabled={busy || !email} type="submit">
            {busy ? t('auth.login.busy') : t('forgot.submit')}
          </button>
          <Link className="edvera-auth__subtle-link" to="/login">
            {t('forgot.backToLogin')}
          </Link>
        </form>
      )}
    </AuthShell>
  );
}
