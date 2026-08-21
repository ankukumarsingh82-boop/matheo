import { ReactNode, useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from './Toast';

const COPIED_RESET_MS = 2000;

type CopyTextButtonProps = {
  value: string;
  idleLabel?: string;
  copiedLabel?: string;
  className?: string;
  disabled?: boolean;
  showIcon?: boolean;
};

export default function CopyTextButton({
  value,
  idleLabel = 'Copy',
  copiedLabel = 'Copied',
  className,
  disabled = false,
  showIcon = false,
}: CopyTextButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const canCopy = Boolean(value) && !disabled;

  useEffect(() => () => {
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
  }, []);

  const markCopied = () => {
    setCopied(true);
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), COPIED_RESET_MS);
  };

  const onCopy = async () => {
    if (!canCopy) return;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(value);
      markCopied();
    } catch {
      toast('Could not copy. Try again.', 'error');
    }
  };

  const icon: ReactNode = showIcon
    ? (copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />)
    : null;

  return (
    <button
      aria-label={copied ? copiedLabel : idleLabel}
      className={className}
      disabled={!canCopy}
      onClick={() => void onCopy()}
      type="button"
    >
      {icon}
      <span aria-live="polite">{copied ? copiedLabel : idleLabel}</span>
    </button>
  );
}
