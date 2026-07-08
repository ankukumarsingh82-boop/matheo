import type { ReactNode } from 'react';
import { AppScaffold } from '../main/AppScaffold';
import { HubChrome } from './HubChrome';

export function HubLayout({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="student-hub-shell">
      <HubChrome />
      <AppScaffold className={className}>
        {children}
      </AppScaffold>
    </div>
  );
}
