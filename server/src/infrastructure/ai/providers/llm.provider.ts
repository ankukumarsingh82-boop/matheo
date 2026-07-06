import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';

export interface LlmRequest {
  prompt: string;
  system?: string;
  maxTokens?: number;
  temperature?: number;
  /**
   * Force JSON output. On OpenAI this maps to response_format={type:"json_object"}
   * (provider-side guarantee that completion is parseable JSON). On Anthropic
   * it's a hint only — the system prompt is still the primary contract.
   */
  jsonObject?: boolean;
  /**
   * Optional vision input. Base64-encoded image bytes (no data: prefix).
   * Supported on GPT vision models. On Anthropic providers the image is
   * dropped and only the textual prompt is sent.
   */
  imageBase64?: string;
  imageMimeType?: string;
}

export interface LlmResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

/**
 * 외부 LLM 호출 어댑터.
  *   AI_LLM_PROVIDER=anthropic | openai | azure-openai
 *
 * 도메인 코드(ai-coach, study-sessions, wrong-notes)는 이 클래스만 의존한다.
 */
@Injectable()
export class LlmProvider {
  private readonly logger = new Logger(LlmProvider.name);
  private readonly apiKey: string;
  private readonly provider: string;
  private readonly model: string;
  private anthropic: Anthropic | null = null;
  private openai: OpenAI | null = null;

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.get<string>('ai.llm.apiKey') ?? '';
    this.provider = (this.config.get<string>('ai.llm.provider') ?? 'anthropic').toLowerCase();
    this.model = this.config.get<string>('ai.llm.model') ?? '';

    if (this.isConfigured()) {
      if (this.provider === 'anthropic') {
        this.anthropic = new Anthropic({ apiKey: this.apiKey });
      } else if (this.provider === 'openai') {
        this.openai = new OpenAI({ apiKey: this.apiKey });
      }
    }
  }

  isReady(): boolean {
    return this.isConfigured();
  }

  configurationMessage(): string {
    if (this.isConfigured()) return '';
    if (this.provider === 'azure-openai') {
      return 'Set AZURE_OPENAI_API_KEY, AZURE_OPENAI_INSTANCE (or AZURE_OPENAI_ENDPOINT), and AZURE_OPENAI_DEPLOYMENT in .env, then restart the backend.';
    }
    if (this.provider === 'openai') {
      return 'Set AI_LLM_API_KEY to your OpenAI API key in .env, then restart the backend.';
    }
    if (this.provider === 'anthropic') {
      return 'Set AI_LLM_API_KEY to your Anthropic API key in .env, then restart the backend.';
    }
    return 'Configure AI_LLM_PROVIDER and API keys in .env, then restart the backend.';
  }

  private isConfigured(): boolean {
    if (this.provider === 'azure-openai') {
      const apiKey = process.env.AZURE_OPENAI_API_KEY ?? this.apiKey;
      const endpoint = this.azureEndpoint();
      const deployment = process.env.AZURE_OPENAI_DEPLOYMENT ?? this.model;
      return Boolean(apiKey && apiKey !== 'PLACEHOLDER_KEY' && endpoint && deployment);
    }
    return Boolean(this.apiKey && this.apiKey !== 'PLACEHOLDER_KEY');
  }

  async generate(req: LlmRequest): Promise<LlmResponse> {
    if (!this.isConfigured()) {
      const hint = this.configurationMessage();
      this.logger.error(`AI LLM not configured. ${hint}`);
      throw new Error(`LLM_PROVIDER_NOT_CONFIGURED: ${hint}`);
    }

    if (this.provider === 'anthropic' && this.anthropic) {
      const res = await this.anthropic.messages.create({
        model: this.model || 'claude-sonnet-4-6',
        max_tokens: req.maxTokens ?? 1024,
        temperature: req.temperature ?? 0.4,
        system: req.system,
        messages: [{ role: 'user', content: req.prompt }],
      });
      const textBlock = res.content.find((b) => b.type === 'text') as { type: 'text'; text: string } | undefined;
      return {
        text: textBlock?.text ?? '',
        inputTokens: res.usage?.input_tokens ?? 0,
        outputTokens: res.usage?.output_tokens ?? 0,
      };
    }

    if (this.provider === 'azure-openai') {
      return this.generateWithAzureOpenAI(req);
    }

    if (this.provider === 'openai' && this.openai) {
      const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
      if (req.system) messages.push({ role: 'system', content: req.system });
      if (req.imageBase64) {
        const mime = req.imageMimeType ?? 'image/jpeg';
        messages.push({
          role: 'user',
          content: [
            { type: 'text', text: req.prompt },
            { type: 'image_url', image_url: { url: `data:${mime};base64,${req.imageBase64}` } },
          ],
        });
      } else {
        messages.push({ role: 'user', content: req.prompt });
      }
      const res = await this.openai.chat.completions.create({
        model: this.model || 'gpt-5.4-mini',
        max_completion_tokens: req.maxTokens ?? 1024,
        ...this.temperatureParam(req.temperature),
        messages,
        ...(req.jsonObject ? { response_format: { type: 'json_object' as const } } : {}),
      });
      const choice = res.choices?.[0];
      return {
        text: choice?.message?.content ?? '',
        inputTokens: res.usage?.prompt_tokens ?? 0,
        outputTokens: res.usage?.completion_tokens ?? 0,
      };
    }

    throw new Error(`LlmProvider: provider=${this.provider} not wired (configured? ${this.isConfigured()}).`);
  }

  private async generateWithAzureOpenAI(req: LlmRequest): Promise<LlmResponse> {
    const endpoint = this.azureEndpoint();
    const deployment = process.env.AZURE_OPENAI_DEPLOYMENT ?? this.model;
    const apiKey = process.env.AZURE_OPENAI_API_KEY ?? this.apiKey;
    if (!endpoint || !deployment || !apiKey) throw new Error('AZURE_OPENAI_NOT_CONFIGURED');

    const messages: any[] = [];
    if (req.system) messages.push({ role: 'system', content: req.system });
    if (req.imageBase64) {
      const mime = req.imageMimeType ?? 'image/jpeg';
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: req.prompt },
          { type: 'image_url', image_url: { url: `data:${mime};base64,${req.imageBase64}` } },
        ],
      });
    } else {
      messages.push({ role: 'user', content: req.prompt });
    }

    const res = await fetch(`${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(process.env.AZURE_OPENAI_API_VERSION ?? '2024-10-21')}`, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        max_completion_tokens: req.maxTokens ?? 1024,
        ...this.temperatureParam(req.temperature),
        messages,
        ...(req.jsonObject ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
    const json: any = await res.json();
    if (!res.ok) throw new Error(`Azure OpenAI failed (${res.status}): ${JSON.stringify(json).slice(0, 300)}`);
    return {
      text: json.choices?.[0]?.message?.content ?? '',
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
    };
  }

  private azureEndpoint(): string {
    const endpoint = process.env.AZURE_OPENAI_ENDPOINT;
    if (endpoint) return endpoint.replace(/\/$/, '');
    const instance = process.env.AZURE_OPENAI_INSTANCE;
    if (!instance) return '';
    if (instance.startsWith('http://') || instance.startsWith('https://')) return instance.replace(/\/$/, '');
    if (instance.endsWith('.openai.azure.com')) return `https://${instance}`;
    return `https://${instance}.openai.azure.com`;
  }

  private temperatureParam(temperature?: number): Record<string, number> {
    const normalized = (this.model || '').toLowerCase();
    if (normalized.startsWith('gpt-5') || normalized.startsWith('o1') || normalized.startsWith('o3') || normalized.startsWith('o4')) return {};
    return { temperature: temperature ?? 0.4 };
  }
}
