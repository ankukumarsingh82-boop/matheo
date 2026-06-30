import type { ReactNode } from 'react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

export default function TeacherScrollFrame({
  children,
  className,
  scrollbars = 'vertical',
  tone = 'list',
  auto = false,
}: {
  children: ReactNode;
  className?: string;
  scrollbars?: 'vertical' | 'horizontal' | 'both' | 'none';
  tone?: 'list' | 'table';
  auto?: boolean;
}) {
  return (
    <div
      className={cn(
        'teacher-scroll-frame',
        tone === 'table' ? 'teacher-scroll-frame--table' : 'teacher-scroll-frame--list',
        auto && 'teacher-scroll-frame--auto',
        className,
      )}
    >
      <ScrollArea
        className={cn(
          'teacher-scroll-panel',
          tone === 'table' ? 'teacher-scroll-panel--table' : 'teacher-scroll-panel--list',
          auto && 'teacher-scroll-panel--auto',
        )}
        scrollbars={scrollbars}
      >
        {children}
      </ScrollArea>
    </div>
  );
}
