import { FormEvent, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { AuthField, AuthShell } from '../components/auth/AuthFrame';
import { post } from '../lib/api';
import { useT } from '../lib/i18n';
import '../styles/auth.css';

export default function ResetPasswordPage() {
  const { t } = useT();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (pw.length < 8) { setErr(t('settings.new')); return; }
    if (pw !== confirm) { setErr(t('settings.passwordMismatch')); return; }
    setBusy(true);
    try {
      await post('/auth/reset-password', { token, password: pw });
      setDone(true);
      setTimeout(() => navigate('/login'), 1500);
    } catch (e: any) {
      setErr(e?.response?.data?.error?.message ?? t('reset.invalidToken'));
    } finally { setBusy(false); }
  };

  if (!token) {
    return (
      <AuthShell description={t('reset.invalidToken')} eyebrow={t('app.brand')} title={t('reset.title')}>
        <div className="edvera-auth__error">
          {t('reset.invalidToken')}
        </div>
        <Link className="edvera-auth__link-button" to="/login">{t('forgot.backToLogin')}</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell description="Set a new password." eyebrow={t('app.brand')} title={t('reset.title')}>
      {done ? (
        <div className="edvera-auth__success">
          {t('reset.success')}
        </div>
      ) : (
        <form className="edvera-auth__form" onSubmit={onSubmit}>
          <AuthField label={t('reset.password')} onChange={setPw} type="password" value={pw} />
          <AuthField label={t('reset.confirm')} onChange={setConfirm} type="password" value={confirm} />
          {err ? <div className="edvera-auth__error">{err}</div> : null}
          <button className="edvera-auth__button" disabled={busy} type="submit">
            {busy ? t('auth.login.busy') : t('reset.submit')}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
