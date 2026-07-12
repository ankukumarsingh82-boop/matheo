import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Sentry from '@sentry/react';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { I18nProvider } from './lib/i18n';
import { initCapacitorBridge } from './native/capacitor-bridge';

registerSW({
  immediate: true,
  onNeedRefresh() {
    // Force the new deploy onto the active tab — stale SW was hiding UI updates.
    window.location.reload();
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;

    const checkForUpdates = () => {
      void registration.update();
    };

    // Pick up deploys while the tab stays open
    window.setInterval(checkForUpdates, 15 * 60 * 1000);

    // Also check when the user returns to the tab
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkForUpdates();
    });

    // If an updated worker is already waiting, activate it immediately.
    if (registration.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    });
  },
});

// Sentry — VITE_SENTRY_DSN 미설정이면 no-op.
const dsn = (import.meta as any).env?.VITE_SENTRY_DSN as string | undefined;
if (dsn) {
  Sentry.init({
    dsn,
    environment: (import.meta as any).env?.MODE ?? 'development',
    tracesSampleRate: Number((import.meta as any).env?.VITE_SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
    // 개인식별정보 제거 — Default Privacy 강화
    sendDefaultPii: false,
  });
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
});

// 안드로이드 래퍼 전용 초기화 — web 빌드에서는 모두 no-op.
initCapacitorBridge().catch(() => { /* ignore */ });

/**
 * Backspace guard — in some environments (Capacitor, old Edge, keyboard hook
 * extensions) Backspace fires history.back() when focus is outside an input,
 * which wipes the page and looks like "Backspace doesn't work" to the user.
 *
 * Policy:
 *   - IME composition (Hindi / Japanese / Chinese and other IMEs): never interfere — let the
 *     IME consume the key to delete jamo / kana / hanzi normally.
 *   - <input>, <textarea>, contenteditable: never prevent default (normal char
 *     deletion).
 *   - Everywhere else (body, button, div, etc.): block history.back().
 */
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Backspace') return;
  // IME composition — Indic scripts, Japanese romaji, etc.
  // Letting the browser handle it is mandatory or composition state breaks.
  if (e.isComposing || (e as KeyboardEvent).keyCode === 229) return;

  const t = e.target as HTMLElement | null;
  if (!t) return;
  const tag = t.tagName?.toLowerCase();
  if (tag === 'textarea') return;
  if (tag === 'input') {
    const input = t as HTMLInputElement;
    // Only block when the input cannot receive edits anyway.
    if (input.disabled || input.readOnly) e.preventDefault();
    return;
  }
  if (t.isContentEditable) return;
  // body / button / div / etc. — block the browser's default "go back".
  e.preventDefault();
}, { capture: true });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <App />
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </I18nProvider>
  </React.StrictMode>,
);
