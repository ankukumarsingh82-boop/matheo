/** Local QA only — never on in a production Vite build. */
export function isLocalQuestionDumpEnabled(): boolean {
  if (import.meta.env.PROD) return false;
  if (import.meta.env.VITE_ENABLE_QB_DUMP === 'true') return true;
  if (typeof window === 'undefined') return false;
  return /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
}

export type NewIngestTypeCounts = {
  available: boolean;
  mcq: number;
  short: number;
  long: number;
  caseStudy: number;
  total: number;
};

export function emptyNewIngestTypeCounts(): NewIngestTypeCounts {
  return { available: false, mcq: 0, short: 0, long: 0, caseStudy: 0, total: 0 };
}
