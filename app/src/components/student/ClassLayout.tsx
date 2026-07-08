import type { ReactNode } from 'react';
import { AppScaffold } from '../main/AppScaffold';
import { ClassSidebar } from './ClassSidebar';

export function ClassLayout({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <AppScaffold className={className} footer={<ClassSidebar />}>
      {children}
    </AppScaffold>
  );
}
