import { useEffect } from 'react';

export default function LandingPage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Vedora — Persistent Concept Memory Workspace';
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <main style={{ background: '#000000', height: '100dvh', overflow: 'hidden', width: '100%' }}>
      <iframe
        src="/landing/index.html"
        style={{ border: 0, display: 'block', height: '100%', width: '100%' }}
        title="Vedora"
      />
    </main>
  );
}
