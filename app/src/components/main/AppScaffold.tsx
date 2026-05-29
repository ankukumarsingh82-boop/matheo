import type { ReactNode } from 'react';
import { Bell, ChevronRight, Sparkles } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
  return (
    <div className={cn('app-screen', className)}>
      <div className="app-screen__scroll">{children}</div>
      {footer}
    </div>
  );
}

export function AppTopBar({ name = 'Aarav', contextLabel, contextIcon, trailing }: AppTopBarProps) {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'M';

  return (
    <div className="app-topbar">
      <div className="app-topbar__brand-wrap">
        <div className="app-topbar__brand">Matheo</div>
        {contextLabel ? (
          <Badge className="app-topbar__context" variant="chip">
            {contextIcon}
            <span>{contextLabel}</span>
            <ChevronRight size={14} />
          </Badge>
        ) : null}
      </div>
      <div className="app-topbar__actions">
        {trailing ?? (
          <Button aria-label="Notifications" size="icon" variant="ghost">
            <Bell size={18} />
          </Button>
        )}
        <Avatar className="app-topbar__avatar">
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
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

export function SectionHeading({ title, meta }: SectionHeadingProps) {
  return (
    <div className="app-section-heading">
      <h2 className="app-section-heading__title">{title}</h2>
      {meta ? <span className="app-section-heading__meta">{meta}</span> : null}
    </div>
  );
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <Card className="app-empty">
      <CardContent className="app-empty__content">
        <div className="app-empty__icon">
          <Sparkles size={16} />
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
