import { FormEvent, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  PasswordInput,
  VedoraAuthPage,
  VedoraBrand,
  VedoraCta,
  VedoraError,
  VedoraField,
  VedoraForm,
  VedoraHeading,
  VedoraInfo,
  VedoraTextLink,
} from '../components/auth/AuthGate';
import { post } from '../lib/api';
import '../styles/auth.css';

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErr(null);
    if (password.length < 8) {
      setErr('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setErr('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await post('/auth/reset-password', { token, password });
      setDone(true);
      setTimeout(() => navigate('/login'), 1500);
    } catch (error: any) {
      setErr(error?.response?.data?.error?.message ?? 'This reset link is invalid or expired.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <VedoraAuthPage
      heroSubtitle={token ? 'Choose a new password for your account.' : 'This reset link is missing or invalid.'}
      heroTitle="Reset password"
    >
      <div className="vedora-gate__top">
        <VedoraBrand />
        <VedoraHeading
          subtitle={token ? 'Choose a new password for your account.' : 'This reset link is missing or invalid.'}
          title="Reset password"
        />
      </div>
      {!token ? (
        <div className="vedora-gate__form">
          <VedoraError>Open the link from your email, or request a new one.</VedoraError>
          <VedoraTextLink to="/forgot-password">Forgot password</VedoraTextLink>
        </div>
      ) : done ? (
        <div className="vedora-gate__form">
          <VedoraInfo>Password updated. Taking you to sign in…</VedoraInfo>
        </div>
      ) : (
        <VedoraForm onSubmit={onSubmit}>
          <VedoraField label="New password">
            <PasswordInput
              autoComplete="new-password"
              onChange={setPassword}
              onToggle={() => setShowPassword((value) => !value)}
              placeholder="At least 8 characters"
              shown={showPassword}
              value={password}
            />
          </VedoraField>
          <VedoraField label="Confirm password">
            <input
              autoComplete="new-password"
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="Re-enter password"
              type={showPassword ? 'text' : 'password'}
              value={confirm}
            />
          </VedoraField>
          <VedoraError>{err}</VedoraError>
          <VedoraCta busy={busy}>{busy ? 'Saving…' : 'Reset password'}</VedoraCta>
        </VedoraForm>
      )}
    </VedoraAuthPage>
  );
}
