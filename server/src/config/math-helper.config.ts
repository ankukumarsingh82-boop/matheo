import { registerAs } from '@nestjs/config';

export default registerAs('mathHelper', () => ({
  // Port 8000 is often taken locally (e.g. Docker KB API). dev:stack uses 8020.
  url: process.env.MATH_HELPER_URL ?? 'http://127.0.0.1:8020',
  timeoutMs: parseInt(process.env.MATH_HELPER_TIMEOUT_MS ?? '300000', 10),
  deepTutorUrl: process.env.DEEPTUTOR_URL ?? '',
  deepTutorPartnerId: process.env.DEEPTUTOR_PARTNER_ID ?? 'my-math-tutor',
  deepTutorToken: process.env.DEEPTUTOR_TOKEN ?? '',
  deepTutorTimeoutMs: parseInt(process.env.DEEPTUTOR_TIMEOUT_MS ?? '120000', 10),
}));
