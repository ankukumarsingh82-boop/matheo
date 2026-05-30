import * as React from 'react';
import * as ScrollAreaPrimitive from '@radix-ui/react-scroll-area';
import { cn } from '@/lib/utils';

type ScrollAreaProps = React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> & {
  scrollbars?: 'vertical' | 'horizontal' | 'both' | 'none';
};

const ScrollArea = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.Root>,
  ScrollAreaProps
>(({ className, children, scrollbars = 'vertical', ...props }, ref) => (
  <ScrollAreaPrimitive.Root ref={ref} className={cn('ui-scroll-area', className)} {...props}>
    <ScrollAreaPrimitive.Viewport className="ui-scroll-area__viewport">
      {children}
    </ScrollAreaPrimitive.Viewport>
    {(scrollbars === 'vertical' || scrollbars === 'both') && <ScrollBar />}
    {(scrollbars === 'horizontal' || scrollbars === 'both') && <ScrollBar orientation="horizontal" />}
    {scrollbars !== 'none' && <ScrollAreaPrimitive.Corner className="ui-scroll-area__corner" />}
  </ScrollAreaPrimitive.Root>
));
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName;

const ScrollBar = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>
>(({ className, orientation = 'vertical', ...props }, ref) => (
  <ScrollAreaPrimitive.ScrollAreaScrollbar
    ref={ref}
    orientation={orientation}
    className={cn('ui-scroll-area__scrollbar', `ui-scroll-area__scrollbar--${orientation}`, className)}
    {...props}
  >
    <ScrollAreaPrimitive.ScrollAreaThumb className="ui-scroll-area__thumb" />
  </ScrollAreaPrimitive.ScrollAreaScrollbar>
));
ScrollBar.displayName = ScrollAreaPrimitive.ScrollAreaScrollbar.displayName;

export { ScrollArea, ScrollBar };
