import { FormEvent, useState } from 'react';
import {
  IdentifierInput,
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
import { buildIdentifierPayload, isValidIdentifier } from '../lib/auth-identifier';
import '../styles/auth.css';

export default function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sentEmail, setSentEmail] = useState(false);

  const onRequest = async (event: FormEvent) => {
    event.preventDefault();
    setErr(null);
    if (!isValidIdentifier('email', identifier)) {
      setErr('Enter a valid email address.');
      return;
    }
    setBusy(true);
    try {
      await post('/auth/forgot-password', buildIdentifierPayload('email', identifier));
      setSentEmail(true);
    } catch {
      setSentEmail(true);
    } finally {
      setBusy(false);
    }
  };

  const heading = sentEmail
    ? { title: 'Forgot password', subtitle: 'If that account exists, we sent a reset link.' }
    : { title: 'Forgot password', subtitle: 'We’ll send a reset link to this email.' };

  return (
    <VedoraAuthPage heroSubtitle={heading.subtitle} heroTitle={heading.title}>
      <div className="vedora-gate__top">
        <VedoraBrand />
        <VedoraHeading
          subtitle={heading.subtitle}
          title={heading.title}
        />
      </div>

      {sentEmail ? (
        <div className="vedora-gate__form">
          <VedoraInfo>Check your email for a reset link. It expires in 30 minutes.</VedoraInfo>
          <VedoraTextLink to="/login">Back to sign in</VedoraTextLink>
        </div>
      ) : (
        <VedoraForm onSubmit={onRequest}>
          <VedoraField label="Email">
            <IdentifierInput channel="email" onChange={setIdentifier} value={identifier} autoFocus />
          </VedoraField>
          <VedoraError>{err}</VedoraError>
          <VedoraCta busy={busy}>{busy ? 'Sending…' : 'Send reset instructions'}</VedoraCta>
          <VedoraTextLink to="/login">Back to sign in</VedoraTextLink>
        </VedoraForm>
      )}
    </VedoraAuthPage>
  );
}
