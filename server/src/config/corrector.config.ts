import { registerAs } from '@nestjs/config';

function parseIntList(raw: string | undefined, fallback: number[]): number[] {
  if (!raw?.trim()) return fallback;
  const parsed = raw
    .split(/[,\s]+/)
    .map((part) => parseInt(part, 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return parsed.length ? parsed : fallback;
}

export default registerAs('corrector', () => ({
  url: process.env.CORRECTOR_URL ?? 'http://127.0.0.1:8030',
  timeoutMs: parseInt(process.env.CORRECTOR_TIMEOUT_MS ?? '600000', 10),
  // Extract/mark stages may sit in Azure 429 backoff for several minutes.
  stageTimeoutMs: parseInt(process.env.CORRECTOR_STAGE_TIMEOUT_MS ?? '600000', 10),
  /** Dedicated budget for homework OCR (PDF raster + vision reasoning). */
  ocrStageTimeoutMs: parseInt(process.env.CORRECTOR_OCR_TIMEOUT_MS ?? '480000', 10),
  /** Dedicated budget for publish-time /homework/solve (multi-question). */
  solveTimeoutMs: parseInt(process.env.CORRECTOR_SOLVE_TIMEOUT_MS ?? '720000', 10),
  /** Delays between homework OCR transport retries (attempts = length + 1). */
  ocrRetryDelaysMs: parseIntList(process.env.OCR_RETRY_DELAYS_MS, [5000, 20000, 45000]),
}));
