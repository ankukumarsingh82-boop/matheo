import { useEffect, useRef, useState } from 'react';
import { GOOGLE_BUTTON_MAX_WIDTH, getGoogleButtonWidth, observeGoogleButtonResize } from '../../lib/google-button';
import { getStaticGoogleClientId, resolveGoogleClientId } from '../../lib/google-client-id';

export function GoogleContinue({
  text = 'continue_with',
  disabled = false,
  onCredential,
  onError,
}: {
  text?: 'continue_with' | 'signin_with' | 'signup_with';
  disabled?: boolean;
  onCredential: (idToken: string) => Promise<void> | void;
  onError?: (message: string) => void;
}) {
  const [googleClientId, setGoogleClientId] = useState(getStaticGoogleClientId());
  const gsiRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (googleClientId) return;
    let active = true;
    void resolveGoogleClientId().then((clientId) => {
      if (active && clientId) setGoogleClientId(clientId);
    });
    return () => {
      active = false;
    };
  }, [googleClientId]);

  useEffect(() => {
    if (!googleClientId || !gsiRef.current || disabled) return;
    let stopObserving = () => {};
    const renderGoogleButton = () => {
      const google = (window as any).google;
      if (!google?.accounts?.id || !gsiRef.current) return;
      gsiRef.current.replaceChildren();
      google.accounts.id.renderButton(gsiRef.current, {
        theme: 'outline',
        size: 'large',
        width: getGoogleButtonWidth(gsiRef.current, GOOGLE_BUTTON_MAX_WIDTH),
        text,
      });
    };

    const init = () => {
      const google = (window as any).google;
      if (!google?.accounts?.id) return;
      google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (resp: { credential: string }) => {
          try {
            await onCredential(resp.credential);
          } catch (error: any) {
            onError?.(error?.message ?? 'Google sign-in failed');
          }
        },
      });
      renderGoogleButton();
      if (gsiRef.current) {
        stopObserving = observeGoogleButtonResize(gsiRef.current, renderGoogleButton);
      }
    };

    if ((window as any).google?.accounts?.id) {
      init();
      return () => stopObserving();
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = init;
    document.body.appendChild(script);
    return () => {
      stopObserving();
    };
  }, [disabled, googleClientId, onCredential, onError, text]);

  if (!googleClientId) return null;

  return (
    <>
      <div className="vedora-gate__divider">or continue with</div>
      <div className="vedora-gate__google" ref={gsiRef} />
    </>
  );
}
