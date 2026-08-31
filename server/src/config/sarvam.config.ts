import { registerAs } from '@nestjs/config';

export default registerAs('sarvam', () => ({
  apiKey: process.env.SARVAM_API_KEY ?? '',
  enabled: process.env.SARVAM_FEEDBACK_ENABLED !== 'false',
  model: process.env.SARVAM_FEEDBACK_MODEL ?? 'sarvam-105b-conversations',
  baseUrl: process.env.SARVAM_API_BASE_URL ?? 'https://api.sarvam.ai/v1',
  timeoutMs: parseInt(process.env.SARVAM_FEEDBACK_TIMEOUT_MS ?? '60000', 10),
}));
