import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { Bell, ChevronRight, CircleDot } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { vedoraLogoUrl } from '@/lib/brandAssets';
import { getInitials } from '@/lib/user-name';
import { cn } from '@/lib/utils';

type AppScaffoldProps = {
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
};

type AppTopBarProps = {
  name?: string;
  contextLabel?: string;
  contextIcon?: ReactNode;
  trailing?: ReactNode;
  supportingText?: string;
};

type PageIntroProps = {
  title: string;
  description?: string;
  eyebrow?: string;
  className?: string;
};

type SectionHeadingProps = {
  title: string;
  meta?: string;
  action?: ReactNode;
};

type EmptyStateProps = {
  title: string;
  description: string;
  action?: ReactNode;
};

type MetricPanelProps = {
  label: string;
  value: string;
  meta?: string;
};

export function AppScaffold({ children, footer, className }: AppScaffoldProps) {
  const location = useLocation();
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = scrollAreaRef.current?.querySelector<HTMLElement>('.ui-scroll-area__viewport');
    viewport?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname, location.search, location.hash]);

  return (
    <div className={cn('app-screen app-shell', className)}>
      <ScrollArea ref={scrollAreaRef} className="app-screen__scroll" scrollbars="vertical">
        <div className="app-screen__content">{children}</div>
      </ScrollArea>
      {footer}
    </div>
  );
}

export function AppTopBar({
  name,
  contextLabel,
  contextIcon,
  trailing,
  supportingText = 'Adaptive NCERT workspace',
}: AppTopBarProps) {
  const navigate = useNavigate();
  const initials = getInitials(name);

  return (
    <div className="app-topbar">
      <div className="app-topbar__brand-wrap">
        <div className="app-topbar__brand-copy">
          <button className="app-topbar__brand-link" onClick={() => navigate('/app')} type="button">
            <div className="app-topbar__brand-lockup">
              <img alt="" aria-hidden="true" className="app-brand-logo" src={vedoraLogoUrl} />
              <span className="app-topbar__brand">Vedora</span>
            </div>
          </button>
          {contextLabel ? (
            <Badge className="app-topbar__context" variant="chip">
              {contextIcon}
              <span>{contextLabel}</span>
              <ChevronRight size={14} />
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="app-topbar__meta">
        <span className="app-topbar__meta-label">Workspace</span>
        <span className="app-topbar__meta-text">{supportingText}</span>
      </div>

      <div className="app-topbar__actions">
        {trailing ?? (
          <Button aria-label="Notifications" size="icon" variant="ghost">
            <Bell size={18} />
          </Button>
        )}
        <Separator className="app-topbar__separator" orientation="vertical" />
        <button
          aria-label="Open profile"
          className="app-topbar__avatar-button"
          onClick={() => navigate('/app/me')}
          type="button"
        >
          <Avatar className="app-topbar__avatar">
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
        </button>
      </div>
    </div>
  );
}

export function PageIntro({ title, description, eyebrow, className }: PageIntroProps) {
  return (
    <div className={cn('app-intro', className)}>
      {eyebrow ? <span className="app-intro__eyebrow">{eyebrow}</span> : null}
      <h1 className="app-intro__title">{title}</h1>
      {description ? <p className="app-intro__description">{description}</p> : null}
    </div>
  );
}

export function SectionHeading({ title, meta, action }: SectionHeadingProps) {
  return (
    <div className="app-section-heading">
      <div>
        <h2 className="app-section-heading__title">{title}</h2>
        {meta ? <span className="app-section-heading__meta">{meta}</span> : null}
      </div>
      {action ? <div className="app-section-heading__action">{action}</div> : null}
    </div>
  );
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <Card className="app-empty">
      <CardContent className="app-empty__content">
        <div className="app-empty__icon">
          <CircleDot size={16} strokeWidth={1.8} />
        </div>
        <div className="app-empty__body">
          <div className="app-empty__title">{title}</div>
          <div className="app-empty__description">{description}</div>
        </div>
        {action}
      </CardContent>
    </Card>
  );
}

export function MetricPanel({ label, value, meta }: MetricPanelProps) {
  return (
    <Card className="app-metric-panel">
      <CardContent className="app-metric-panel__content">
        <span className="app-metric-panel__label">{label}</span>
        <span className="app-metric-panel__value">{value}</span>
        {meta ? <span className="app-metric-panel__meta">{meta}</span> : null}
      </CardContent>
    </Card>
  );
}
