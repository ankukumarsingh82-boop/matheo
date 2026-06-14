import type { ReactNode } from 'react';
import { Glyph } from '../onboarding/Glyph';

export function AuthHeroArtwork({ alt = 'Study desk with mathematics notes' }: { alt?: string }) {
  return (
    <div className="edvera-auth__visual-art">
      <img
        alt={alt}
        className="edvera-auth__visual-image"
        decoding="async"
        fetchPriority="high"
        height={1024}
        loading="eager"
        src="/auth/auth-study-photo.webp"
        width={1536}
      />
    </div>
  );
}

export function AuthShell({
  eyebrow,
  title,
  description,
  children,
  footer,
  hero,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
  hero?: ReactNode;
}) {
  return (
    <div className="edvera-auth">
      <div className="edvera-auth__shell">
        <aside className="edvera-auth__hero">
          {hero ?? <DefaultHero />}
        </aside>

        <section className="edvera-auth__panel">
          <div className="edvera-auth__panel-intro">
            <span className="edvera-auth__eyebrow">{eyebrow}</span>
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
          <div className="edvera-auth__body">{children}</div>
          {footer ? <div className="edvera-auth__footer">{footer}</div> : null}
        </section>
      </div>
    </div>
  );
}

export function AuthField({
  label,
  type = 'text',
  value,
  onChange,
  autoComplete,
  placeholder,
}: {
  label: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: string;
  placeholder?: string;
}) {
  return (
    <div className="edvera-auth__field">
      <label>{label}</label>
      <input
        autoComplete={autoComplete}
        placeholder={placeholder}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function DefaultHero() {
  return (
    <>
      <div className="edvera-auth__brand">
        <Glyph.Logo accent="var(--auth-text)" />
        <span className="edvera-auth__badge">NCERT 7-12</span>
      </div>

      <div className="edvera-auth__headline">
        <span className="edvera-auth__eyebrow">Account</span>
        <h2>Continue to Vedora</h2>
      </div>

      <div className="edvera-auth__visual">
        <AuthHeroArtwork />
      </div>
    </>
  );
}
