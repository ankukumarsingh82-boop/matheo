import type { FormEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { IdentifierChannel } from '../../lib/auth-identifier';
import { AuthHeroArtwork } from './AuthFrame';

export function VedoraAuthPage({
  children,
  center = false,
  heroTitle,
  heroSubtitle,
}: {
  children: ReactNode;
  center?: boolean;
  heroTitle?: string;
  heroSubtitle?: string;
}) {
  return (
    <div className={center ? 'vedora-gate vedora-gate--center' : 'vedora-gate'}>
      <div className="vedora-gate__shell">
        <aside className="vedora-gate__hero">
          <VedoraBrand />
          {heroTitle ? (
            <div className="vedora-gate__hero-copy">
              <h2 className="vedora-gate__hero-title">{heroTitle}</h2>
              {heroSubtitle ? <p className="vedora-gate__hero-sub">{heroSubtitle}</p> : null}
            </div>
          ) : null}
          <div className="vedora-gate__visual">
            <AuthHeroArtwork />
          </div>
        </aside>
        <div className="vedora-gate__phone">{children}</div>
      </div>
    </div>
  );
}

export function VedoraBrand() {
  return (
    <div className="vedora-gate__brand">
      <div className="vedora-gate__mark" aria-hidden="true">V</div>
      <div className="vedora-gate__brand-name">Vedora</div>
    </div>
  );
}

export function VedoraTabs({
  tab,
  onChange,
}: {
  tab: 'signin' | 'signup';
  onChange: (tab: 'signin' | 'signup') => void;
}) {
  return (
    <div className="vedora-gate__tabs" role="tablist" aria-label="Account">
      <button
        className={`vedora-gate__tab${tab === 'signin' ? ' is-active' : ''}`}
        onClick={() => onChange('signin')}
        role="tab"
        type="button"
        aria-selected={tab === 'signin'}
      >
        Sign in
      </button>
      <button
        className={`vedora-gate__tab${tab === 'signup' ? ' is-active' : ''}`}
        onClick={() => onChange('signup')}
        role="tab"
        type="button"
        aria-selected={tab === 'signup'}
      >
        Create account
      </button>
    </div>
  );
}

export function VedoraHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <>
      <h1 className="vedora-gate__title">{title}</h1>
      {subtitle ? <p className="vedora-gate__sub">{subtitle}</p> : null}
    </>
  );
}

export function VedoraForm({
  children,
  onSubmit,
}: {
  children: ReactNode;
  onSubmit?: (event: FormEvent) => void;
}) {
  return (
    <form className="vedora-gate__form" onSubmit={onSubmit ?? ((event) => event.preventDefault())}>
      {children}
    </form>
  );
}

export function VedoraField({
  label,
  extra,
  children,
}: {
  label: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="vedora-gate__field">
      <div className="vedora-gate__label-row">
        <label>{label}</label>
        {extra}
      </div>
      {children}
    </div>
  );
}

export function ChannelSwitch({
  channel,
  onChange,
}: {
  channel: IdentifierChannel;
  onChange: (channel: IdentifierChannel) => void;
}) {
  return (
    <div className="vedora-gate__channel" role="group" aria-label="Email or mobile">
      <button
        className={`vedora-gate__channel-btn${channel === 'email' ? ' is-active' : ''}`}
        onClick={() => onChange('email')}
        type="button"
      >
        Email
      </button>
      <button
        className={`vedora-gate__channel-btn${channel === 'phone' ? ' is-active' : ''}`}
        onClick={() => onChange('phone')}
        type="button"
      >
        Mobile
      </button>
    </div>
  );
}

export function IdentifierInput({
  channel,
  value,
  onChange,
  autoFocus = false,
}: {
  channel: IdentifierChannel;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  if (channel === 'phone') {
    return (
      <div className="vedora-gate__phone-input">
        <span>+91</span>
        <input
          autoComplete="tel"
          autoFocus={autoFocus}
          inputMode="numeric"
          maxLength={10}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 10))}
          placeholder="98765 43210"
          type="tel"
          value={value}
        />
      </div>
    );
  }

  return (
    <input
      autoComplete="email"
      autoFocus={autoFocus}
      onChange={(event) => onChange(event.target.value)}
      placeholder="you@example.com"
      type="email"
      value={value}
    />
  );
}

export function PasswordInput({
  value,
  onChange,
  autoComplete = 'current-password',
  placeholder = 'Enter your password',
  shown,
  onToggle,
}: {
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
  shown: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="vedora-gate__input-wrap">
      <input
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        type={shown ? 'text' : 'password'}
        value={value}
      />
      <button className="vedora-gate__toggle-pw" onClick={onToggle} type="button">
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

export function VedoraCta({
  children,
  busy = false,
  disabled = false,
  type = 'submit',
  onClick,
}: {
  children: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  type?: 'submit' | 'button';
  onClick?: () => void;
}) {
  return (
    <button className="vedora-gate__cta" disabled={busy || disabled} onClick={onClick} type={type}>
      {children}
    </button>
  );
}

export function VedoraError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <div className="vedora-gate__error">{children}</div>;
}

export function VedoraInfo({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <div className="vedora-gate__info">{children}</div>;
}

export function VedoraDivider({ children = 'or continue with' }: { children?: ReactNode }) {
  return <div className="vedora-gate__divider">{children}</div>;
}

export function VedoraFootnote({ children }: { children: ReactNode }) {
  return <div className="vedora-gate__footnote">{children}</div>;
}

export function VedoraBackButton({ onClick, children = 'Back' }: { onClick: () => void; children?: ReactNode }) {
  return (
    <button className="vedora-gate__back" onClick={onClick} type="button">
      {children}
    </button>
  );
}

export function VedoraTextLink({
  to,
  onClick,
  children,
}: {
  to?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  if (to) {
    return (
      <Link className="vedora-gate__link" to={to}>
        {children}
      </Link>
    );
  }
  return (
    <button className="vedora-gate__link" onClick={onClick} type="button">
      {children}
    </button>
  );
}
