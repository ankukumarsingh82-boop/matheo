import { registerAs } from '@nestjs/config';

export default registerAs('corrector', () => ({
  url: process.env.CORRECTOR_URL ?? 'http://127.0.0.1:8030',
  timeoutMs: parseInt(process.env.CORRECTOR_TIMEOUT_MS ?? '600000', 10),
  // Extract/mark stages may sit in Azure 429 backoff for several minutes.
  stageTimeoutMs: parseInt(process.env.CORRECTOR_STAGE_TIMEOUT_MS ?? '600000', 10),
  /** Dedicated budget for publish-time /homework/solve (multi-question). */
  solveTimeoutMs: parseInt(process.env.CORRECTOR_SOLVE_TIMEOUT_MS ?? '720000', 10),
}));
