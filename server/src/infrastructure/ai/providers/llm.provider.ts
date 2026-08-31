import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import {
  LLM_FETCH_TIMEOUT_MS,
  azureEmptyContentError,
  isLlmCallRetriable,
  readAzureChatChoice,
  shouldRetryEmptyAzureContent,
} from '../llm-retry.util';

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
        ...this.temperatureParam(req.temperature, this.model),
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

    const messages: Array<Record<string, unknown>> = [];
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

    const url = `${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(process.env.AZURE_OPENAI_API_VERSION ?? '2024-10-21')}`;
    const requestedTokens = req.maxTokens ?? 1024;
    const first = await this.postAzureChatCompletion({
      url,
      apiKey,
      deployment,
      messages,
      req,
      maxTokens: requestedTokens,
    });
    if (first.text.trim()) return first.response;

    if (shouldRetryEmptyAzureContent(first.finishReason, first.usage)) {
      const doubled = requestedTokens * 2;
      this.logger.warn(
        `Azure empty content finish_reason=${first.finishReason ?? 'unknown'}; retrying with ${doubled} tokens`,
      );
      const retry = await this.postAzureChatCompletion({
        url,
        apiKey,
        deployment,
        messages,
        req,
        maxTokens: doubled,
      });
      if (retry.text.trim()) return retry.response;
      throw azureEmptyContentError(retry.finishReason, retry.usage, { budgetRetried: true });
    }

    throw azureEmptyContentError(first.finishReason, first.usage);
  }

  private async postAzureChatCompletion(opts: {
    url: string;
    apiKey: string;
    deployment: string;
    messages: Array<Record<string, unknown>>;
    req: LlmRequest;
    maxTokens: number;
  }): Promise<{
    text: string;
    finishReason: string | null;
    usage: ReturnType<typeof readAzureChatChoice>['usage'];
    response: LlmResponse;
  }> {
    const { url, apiKey, deployment, messages, req, maxTokens } = opts;
    const sharedBody: Record<string, unknown> = {
      max_completion_tokens: maxTokens,
      messages,
      ...(req.jsonObject ? { response_format: { type: 'json_object' } } : {}),
    };

    const tryOnce = async (includeTemperature: boolean) => {
      const body = {
        ...sharedBody,
        ...(includeTemperature ? this.temperatureParam(req.temperature, deployment) : {}),
      };
      return this.azureChatFetch(url, apiKey, body);
    };

    let { res, json } = await tryOnce(true);
    if (
      !res.ok &&
      res.status === 400 &&
      this.isUnsupportedTemperatureError(json) &&
      Object.keys(this.temperatureParam(req.temperature, deployment)).length > 0
    ) {
      this.logger.warn(
        `Azure deployment "${deployment}" rejected temperature; retrying without temperature`,
      );
      ({ res, json } = await tryOnce(false));
    }

    if (!res.ok) {
      throw new Error(`Azure OpenAI failed (${res.status}): ${JSON.stringify(json).slice(0, 300)}`);
    }

    const parsed = readAzureChatChoice(json);
    return {
      text: parsed.text,
      finishReason: parsed.finishReason,
      usage: parsed.usage,
      response: {
        text: parsed.text,
        inputTokens: parsed.inputTokens,
        outputTokens: parsed.outputTokens,
      },
    };
  }

  private async azureChatFetch(
    url: string,
    apiKey: string,
    body: Record<string, unknown>,
  ): Promise<{ res: Response; json: unknown }> {
    const attempt = async () => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(LLM_FETCH_TIMEOUT_MS),
      });
      const json: unknown = await res.json().catch(() => ({}));
      return { res, json };
    };

    try {
      return await attempt();
    } catch (err) {
      if (!isLlmCallRetriable(err)) throw err;
      this.logger.warn(`Azure fetch failed; retrying once: ${(err as Error).message}`);
      return attempt();
    }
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

  /**
   * Newer Azure/OpenAI chat models (gpt-5*, o-series, some deployments) only accept
   * the default temperature. Prefer omitting the param over sending a custom value.
   * Check both configured model id and Azure deployment name (they often differ).
   */
  private temperatureParam(
    temperature?: number,
    modelOrDeployment?: string,
  ): Record<string, number> {
    const candidates = [modelOrDeployment, this.model, process.env.AZURE_OPENAI_DEPLOYMENT]
      .filter(Boolean)
      .map((s) => String(s).toLowerCase());
    if (candidates.some((name) => this.modelOmitsCustomTemperature(name))) return {};
    return { temperature: temperature ?? 0.4 };
  }

  private modelOmitsCustomTemperature(name: string): boolean {
    return (
      name.startsWith('gpt-5') ||
      name.startsWith('o1') ||
      name.startsWith('o3') ||
      name.startsWith('o4') ||
      name.includes('gpt-5') ||
      /(?:^|[^a-z])o[134](?:[^a-z]|$)/.test(name)
    );
  }

  private isUnsupportedTemperatureError(json: unknown): boolean {
    const text = JSON.stringify(json ?? {}).toLowerCase();
    return text.includes('temperature') && (text.includes('unsupported') || text.includes('does not support'));
  }
}
