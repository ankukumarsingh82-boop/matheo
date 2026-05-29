import { registerAs } from '@nestjs/config';

export default registerAs('mathOcr', () => ({
  apiKey: process.env.OPENAI_API_KEY ?? process.env.AI_VISION_API_KEY ?? process.env.AI_LLM_API_KEY ?? '',
  model: process.env.MATH_OCR_MODEL ?? 'gpt-5.4-mini',
  timeoutMs: parseInt(process.env.MATH_OCR_TIMEOUT_MS ?? '180000', 10),
}));
