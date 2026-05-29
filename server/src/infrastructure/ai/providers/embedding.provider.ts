import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

/**
 * 임베딩 생성 — 유사문제 검색 / Concept 매칭 기반.
 *
 *   AI_EMBEDDING_PROVIDER=openai | azure-openai
 *
 *   pgvector 도입 시 Problem.embedding 컬럼에 저장하고 코사인 유사도 검색.
 *   현재는 in-memory 비교 또는 Redis 캐시 활용.
 */
@Injectable()
export class EmbeddingProvider {
  private readonly logger = new Logger(EmbeddingProvider.name);
  private readonly apiKey: string;
  private readonly provider: string;
  private readonly model: string;
  private openai: OpenAI | null = null;

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.get<string>('ai.embedding.apiKey') ?? '';
    this.provider = (this.config.get<string>('ai.embedding.provider') ?? 'openai').toLowerCase();
    this.model = this.config.get<string>('ai.embedding.model') ?? 'text-embedding-3-large';

    if (this.isConfigured() && this.provider === 'openai') {
      this.openai = new OpenAI({ apiKey: this.apiKey });
    }
  }

  private isConfigured(): boolean {
    return !!this.apiKey && this.apiKey !== 'api입력칸';
  }

  async embed(text: string): Promise<number[]> {
    if (!this.isConfigured()) {
      this.logger.error('AI_EMBEDDING_API_KEY not configured.');
      throw new Error('EMBEDDING_PROVIDER_NOT_CONFIGURED');
    }
    if (this.provider === 'openai' && this.openai) {
      const res = await this.openai.embeddings.create({
        model: this.model,
        input: text,
      });
      return res.data[0]?.embedding ?? [];
    }
    if (this.provider === 'azure-openai') {
      const [embedding] = await this.azureEmbed([text]);
      return embedding ?? [];
    }
    throw new Error(`EmbeddingProvider: provider=${this.provider} not wired`);
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (!this.isConfigured()) throw new Error('EMBEDDING_PROVIDER_NOT_CONFIGURED');
    if (this.provider === 'openai' && this.openai) {
      const res = await this.openai.embeddings.create({
        model: this.model,
        input: texts,
      });
      return res.data.map((d) => d.embedding);
    }
    if (this.provider === 'azure-openai') return this.azureEmbed(texts);
    return Promise.all(texts.map((t) => this.embed(t)));
  }

  private async azureEmbed(input: string[]): Promise<number[][]> {
    const endpoint = this.azureEndpoint();
    const deployment = process.env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT ?? this.model;
    const apiKey = process.env.AZURE_OPENAI_API_KEY ?? this.apiKey;
    if (!endpoint || !deployment || !apiKey) throw new Error('AZURE_OPENAI_EMBEDDING_NOT_CONFIGURED');
    const res = await fetch(`${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/embeddings?api-version=${encodeURIComponent(process.env.AZURE_OPENAI_API_VERSION ?? '2024-10-21')}`, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input }),
    });
    const json: any = await res.json();
    if (!res.ok) throw new Error(`Azure OpenAI embeddings failed (${res.status}): ${JSON.stringify(json).slice(0, 300)}`);
    return (json.data ?? []).map((item: { embedding?: number[] }) => item.embedding ?? []);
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
}
