import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';

export interface VisionParseResult {
  body: string;        // 인식된 문제 본문 (LaTeX 변환 포함)
  answer?: string;     // 정답이 보이면 추출
  source?: string;     // 식별 가능한 출처 (시험명·페이지)
  confidence: number;  // 0~1
}

/**
 * 사진 → 수학 문제 파싱.
 * 오답노트 페이지의 "사진으로 등록" + 학습 페이지의 "교과서 사진" 흐름에서 사용.
 *
 * 인도 launch 핵심 가치 — NCERT 교과서 / 손풀이 사진을 LaTeX 으로 자동 변환.
 *
 * 동작 모드:
 *   1) AI_VISION_API_KEY 미설정: stub fallback (메시지만 반환)
 *   2) provider='anthropic': Claude vision (claude-sonnet-4-6) — 권장
  *   3) provider='openai' | 'azure-openai': GPT vision model
 */
@Injectable()
export class VisionProvider {
  private readonly logger = new Logger(VisionProvider.name);
  private readonly apiKey: string;
  private readonly provider: string;
  private readonly model: string;
  private anthropic: Anthropic | null = null;
  private openai: OpenAI | null = null;

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.get<string>('ai.vision.apiKey') ?? '';
    this.provider = (this.config.get<string>('ai.vision.provider') ?? 'anthropic').toLowerCase();
    this.model = this.config.get<string>('ai.vision.model') ?? 'gpt-5.4-mini';

    if (this.isConfigured()) {
      if (this.provider === 'anthropic') this.anthropic = new Anthropic({ apiKey: this.apiKey });
      else if (this.provider === 'openai') this.openai = new OpenAI({ apiKey: this.apiKey });
    }
  }

  private isConfigured() {
    return !!this.apiKey && this.apiKey !== 'PLACEHOLDER_KEY';
  }

  async parseProblemImage(imageBuffer: Buffer): Promise<VisionParseResult> {
    if (!this.isConfigured()) {
      // 운영에서는 들어오면 안 됨. 호출자가 명확하게 사용자에게 안내하도록 throw.
      this.logger.error('Vision API not configured.');
      throw new Error('VISION_PROVIDER_NOT_CONFIGURED');
    }

    if (this.provider === 'anthropic' && this.anthropic) {
      return this.parseWithAnthropic(imageBuffer);
    }
    if (this.provider === 'azure-openai') {
      return this.parseWithAzureOpenAI(imageBuffer);
    }
    if (this.provider === 'openai' && this.openai) {
      return this.parseWithOpenAI(imageBuffer);
    }

    throw new Error(`VisionProvider: provider=${this.provider} not implemented`);
  }

  /**
   * OpenAI gpt-4o Vision — base64 이미지를 messages 의 image_url 로 전달.
   * Claude vision 과 동일하게 JSON 출력 강제.
   */
  private async parseWithOpenAI(imageBuffer: Buffer): Promise<VisionParseResult> {
    const base64 = imageBuffer.toString('base64');
    const mediaType = this.detectMediaType(imageBuffer);
    const dataUrl = `data:${mediaType};base64,${base64}`;

    const res = await this.openai!.chat.completions.create({
      model: this.model || 'gpt-5.4-mini',
      max_completion_tokens: 1000,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You are a math OCR. Extract the problem text from the image. ' +
            'Output strict JSON: { "body": string, "answer": string|null, "source": string|null, "confidence": number }. ' +
            'Use LaTeX for math with \\( ... \\) inline and \\[ ... \\] display delimiters. ' +
            'Do not use raw $...$ delimiters. Do not solve the problem — just transcribe.',
        },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: dataUrl } },
            { type: 'text', text: 'Transcribe this math problem. Return JSON only.' },
          ],
        },
      ],
    });
    const text = res.choices?.[0]?.message?.content ?? '{}';
    try {
      const json = JSON.parse(text);
      return {
        body: String(json.body ?? '').trim() || '[empty]',
        answer: json.answer ?? undefined,
        source: json.source ?? undefined,
        confidence: typeof json.confidence === 'number' ? json.confidence : 0.7,
      };
    } catch (e) {
      this.logger.warn(`OpenAI vision JSON parse failed; raw="${text.slice(0, 200)}"`);
      return { body: text.slice(0, 500), confidence: 0.4 };
    }
  }

  private async parseWithAzureOpenAI(imageBuffer: Buffer): Promise<VisionParseResult> {
    const endpoint = this.azureEndpoint();
    const deployment = process.env.AZURE_OPENAI_VISION_DEPLOYMENT ?? process.env.AZURE_OPENAI_DEPLOYMENT ?? this.model;
    const apiKey = process.env.AZURE_OPENAI_API_KEY ?? this.apiKey;
    if (!endpoint || !deployment || !apiKey) throw new Error('AZURE_OPENAI_VISION_NOT_CONFIGURED');

    const base64 = imageBuffer.toString('base64');
    const mediaType = this.detectMediaType(imageBuffer);
    const dataUrl = `data:${mediaType};base64,${base64}`;
    const res = await fetch(`${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(process.env.AZURE_OPENAI_API_VERSION ?? '2024-10-21')}`, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        max_completion_tokens: 1000,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are a math OCR. Extract the problem text from the image. ' +
              'Output strict JSON: { "body": string, "answer": string|null, "source": string|null, "confidence": number }. ' +
              'Use LaTeX for math with \\( ... \\) inline and \\[ ... \\] display delimiters. ' +
              'Do not use raw $...$ delimiters. Do not solve the problem — just transcribe.',
          },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: dataUrl } },
              { type: 'text', text: 'Transcribe this math problem. Return JSON only.' },
            ],
          },
        ],
      }),
    });
    const payload: any = await res.json();
    if (!res.ok) throw new Error(`Azure OpenAI vision failed (${res.status}): ${JSON.stringify(payload).slice(0, 300)}`);
    const text = payload.choices?.[0]?.message?.content ?? '{}';
    try {
      const json = JSON.parse(text);
      return {
        body: String(json.body ?? '').trim() || '[empty]',
        answer: json.answer ?? undefined,
        source: json.source ?? undefined,
        confidence: typeof json.confidence === 'number' ? json.confidence : 0.7,
      };
    } catch {
      this.logger.warn(`Azure OpenAI vision JSON parse failed; raw="${text.slice(0, 200)}"`);
      return { body: text.slice(0, 500), confidence: 0.4 };
    }
  }

  /**
   * Claude Vision — 이미지 → JSON {body, answer?, source?, confidence}
   * 시스템 프롬프트로 LaTeX 기호 정규화 (∫·π·√ 등) 강제.
   */
  private async parseWithAnthropic(imageBuffer: Buffer): Promise<VisionParseResult> {
    const base64 = imageBuffer.toString('base64');
    const mediaType = this.detectMediaType(imageBuffer) as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

    const res = await this.anthropic!.messages.create({
      model: this.model,
      max_tokens: 1000,
      system:
        'You are a math OCR. Extract the problem text from the image. ' +
        'Output strict JSON: { "body": string, "answer": string|null, "source": string|null, "confidence": number }. ' +
        'Use LaTeX for math with \\( ... \\) inline and \\[ ... \\] display delimiters. ' +
        'Do not use raw $...$ delimiters. Do not solve the problem — just transcribe.',
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
          { type: 'text', text: 'Transcribe this math problem. Return JSON only.' },
        ],
      }],
    });

    const textBlock = res.content.find((b) => b.type === 'text') as { type: 'text'; text: string } | undefined;
    const text = textBlock?.text ?? '{}';
    try {
      // Claude 가 코드펜스로 감싸 줄 수 있음 → 추출
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      const json = JSON.parse(jsonMatch ? jsonMatch[0] : text);
      return {
        body: String(json.body ?? '').trim() || '[empty]',
        answer: json.answer ?? undefined,
        source: json.source ?? undefined,
        confidence: typeof json.confidence === 'number' ? json.confidence : 0.7,
      };
    } catch (e) {
      this.logger.warn(`Vision JSON parse failed; raw="${text.slice(0, 200)}"`);
      return { body: text.slice(0, 500), confidence: 0.4 };
    }
  }

  /** 이미지 첫 바이트로 media type 판별 (JPEG/PNG/GIF/WEBP). */
  private detectMediaType(buf: Buffer): string {
    if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
    if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
    if (buf[0] === 0x47 && buf[1] === 0x49) return 'image/gif';
    if (buf.slice(0, 4).toString() === 'RIFF') return 'image/webp';
    return 'image/jpeg'; // fallback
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
