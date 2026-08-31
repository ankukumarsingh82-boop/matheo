import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type SarvamChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

@Injectable()
export class SarvamChatClient {
  private readonly logger = new Logger(SarvamChatClient.name);

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.apiKey()) && this.enabled();
  }

  model(): string {
    return this.config.get<string>('sarvam.model') ?? 'sarvam-105b-conversations';
  }

  async complete(messages: SarvamChatMessage[]): Promise<string> {
    const apiKey = this.apiKey();
    if (!apiKey || !this.enabled()) {
      throw new Error('Sarvam is not configured');
    }

    const baseUrl = (this.config.get<string>('sarvam.baseUrl') ?? 'https://api.sarvam.ai/v1').replace(/\/$/, '');
    const timeoutMs = this.config.get<number>('sarvam.timeoutMs') ?? 60_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': apiKey,
        },
        body: JSON.stringify({
          model: this.model(),
          messages,
          temperature: 0.3,
          max_tokens: 4096,
          reasoning_effort: null,
        }),
      });

      const raw = await response.text();
      if (!response.ok) {
        this.logger.warn(`Sarvam chat failed status=${response.status} body=${raw.slice(0, 240)}`);
        throw new Error(`Sarvam chat failed (${response.status})`);
      }

      const payload = JSON.parse(raw) as {
        choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
      };
      const content = payload.choices?.[0]?.message?.content;
      const text = Array.isArray(content)
        ? content.map((part) => (typeof part === 'string' ? part : part.text ?? '')).join('')
        : content ?? '';
      if (!text.trim()) {
        throw new Error('Sarvam chat returned empty content');
      }
      return text;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Sarvam chat timed out after ${timeoutMs}ms`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  private apiKey(): string {
    return this.config.get<string>('sarvam.apiKey') ?? '';
  }

  private enabled(): boolean {
    return this.config.get<boolean>('sarvam.enabled') !== false;
  }
}
