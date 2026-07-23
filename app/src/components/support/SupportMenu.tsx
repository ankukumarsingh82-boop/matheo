import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CircleHelp, Mail, Phone } from 'lucide-react';
import { SUPPORT_EMAILS, SUPPORT_PHONES } from '@/lib/supportContacts';
import { cn } from '@/lib/utils';
import '../../styles/support-menu.css';

type SupportMenuProps = {
  triggerClassName?: string;
  iconSize?: number;
  label?: string;
  /** Open the panel above the trigger (for bottom rails). */
  placement?: 'down' | 'up';
  /** Align panel to the start (left) or end (right) of the trigger. */
  align?: 'start' | 'end';
  ariaLabel?: string;
};

export function SupportMenu({
  triggerClassName,
  iconSize = 20,
  label,
  placement = 'down',
  align = 'end',
  ariaLabel = 'Support',
}: SupportMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target || !rootRef.current?.contains(target)) {
        setOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !panelRef.current || !rootRef.current) return;

    const panel = panelRef.current;
    panel.style.left = '';
    panel.style.right = '';
    panel.style.top = '';
    panel.style.bottom = '';

    const margin = 12;
    const rootBox = rootRef.current.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    if (align === 'start') {
      panel.style.left = '0px';
      panel.style.right = 'auto';
    } else {
      panel.style.right = '0px';
      panel.style.left = 'auto';
    }

    let nextBox = panel.getBoundingClientRect();
    if (nextBox.left < margin) {
      panel.style.left = `${Math.max(margin - rootBox.left, 0)}px`;
      panel.style.right = 'auto';
      nextBox = panel.getBoundingClientRect();
    }
    if (nextBox.right > viewportWidth - margin) {
      panel.style.right = `${Math.max(rootBox.right - (viewportWidth - margin), 0)}px`;
      panel.style.left = 'auto';
      nextBox = panel.getBoundingClientRect();
    }

    if (placement === 'up') {
      panel.style.bottom = 'calc(100% + 8px)';
      panel.style.top = 'auto';
      nextBox = panel.getBoundingClientRect();
      if (nextBox.top < margin) {
        panel.style.top = 'calc(100% + 8px)';
        panel.style.bottom = 'auto';
      }
    } else {
      panel.style.top = 'calc(100% + 8px)';
      panel.style.bottom = 'auto';
      nextBox = panel.getBoundingClientRect();
      if (nextBox.bottom > viewportHeight - margin) {
        panel.style.bottom = 'calc(100% + 8px)';
        panel.style.top = 'auto';
      }
    }
  }, [open, align, placement]);

  return (
    <div
      className={cn('support-menu', label && 'support-menu--block')}
      ref={rootRef}
    >
      <button
        aria-controls={panelId}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={label ? undefined : ariaLabel}
        className={cn(
          'support-menu__trigger',
          label && 'support-menu__trigger--block',
          triggerClassName,
        )}
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <CircleHelp size={iconSize} />
        {label ? <span>{label}</span> : null}
      </button>

      {open ? (
        <div
          className={cn(
            'support-menu__panel',
            placement === 'up' && 'support-menu__panel--up',
            align === 'start' && 'support-menu__panel--start',
          )}
          id={panelId}
          ref={panelRef}
          role="dialog"
          aria-label="Contact support"
        >
          <p className="support-menu__heading">Need help? Call us</p>
          <div className="support-menu__list">
            {SUPPORT_PHONES.map((phone) => (
              <a
                className="support-menu__link support-menu__link--phone"
                href={phone.href}
                key={phone.href}
              >
                <span className="support-menu__link-icon" aria-hidden="true">
                  <Phone size={16} />
                </span>
                <span className="support-menu__link-copy">
                  <span className="support-menu__link-label">Call</span>
                  <span className="support-menu__link-value">{phone.label}</span>
                </span>
              </a>
            ))}
          </div>

          <p className="support-menu__heading support-menu__heading--secondary">Email us</p>
          <div className="support-menu__list">
            {SUPPORT_EMAILS.map((email) => (
              <a
                className="support-menu__link"
                href={`mailto:${email}`}
                key={email}
              >
                <span className="support-menu__link-icon" aria-hidden="true">
                  <Mail size={16} />
                </span>
                <span className="support-menu__link-copy">
                  <span className="support-menu__link-label">Email</span>
                  <span className="support-menu__link-value">{email}</span>
                </span>
              </a>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
