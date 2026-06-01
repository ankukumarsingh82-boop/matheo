import { BadRequestException, GatewayTimeoutException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type MathOcrResult = {
  text: string;
  latex?: string | null;
  confidence?: number | null;
  source: 'azure-openai';
};

@Injectable()
export class MathOcrService {
  constructor(private readonly config: ConfigService) {}

  async extract(file: Express.Multer.File): Promise<MathOcrResult> {
    try {
      if (!file) throw new BadRequestException('file is required');
      if (!file.buffer?.length) throw new BadRequestException('Uploaded file body is empty.');
      if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
        return await this.extractPdf(file);
      }
      if (!file.mimetype.startsWith('image/')) {
        throw new BadRequestException('Only image/* or PDF files are supported');
      }
      return await this.extractImage(file);
    } catch (err) {
      if (err instanceof HttpException) throw err;
      const message = this.formatError(err);
      throw new ServiceUnavailableException(`Math OCR failed: ${message}`);
    }
  }

  private async extractImage(file: Express.Multer.File): Promise<MathOcrResult> {
    const dataUrl = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
    return this.extractWithOpenAi([
      { type: 'input_text', text: this.prompt() },
      { type: 'input_image', image_url: dataUrl },
    ]);
  }

  private async extractPdf(file: Express.Multer.File): Promise<MathOcrResult> {
    return this.extractWithOpenAi([
      { type: 'input_text', text: this.prompt() },
      {
        type: 'input_file',
        filename: file.originalname || 'upload.pdf',
        file_data: `data:application/pdf;base64,${file.buffer.toString('base64')}`,
      },
    ]);
  }

  private async extractWithOpenAi(content: unknown[]): Promise<MathOcrResult> {
    const json = await this.openAiFetch({
      model: this.model(),
      input: [{ role: 'user', content }],
      text: { format: { type: 'json_object' } },
    });
    const raw = this.outputText(json);
    const parsed = this.parseJson(raw);
    const text = String(parsed.text ?? parsed.latex ?? '').trim();
    const latex = typeof parsed.latex === 'string' && parsed.latex.trim() ? parsed.latex.trim() : text;
    if (!text) throw new BadRequestException('Math OCR could not read this file clearly.');
    return {
      text,
      latex,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : null,
      source: 'azure-openai',
    };
  }

  private async openAiFetch(body: Record<string, unknown>): Promise<any> {
    const apiKey = this.config.get<string>('mathOcr.azureApiKey');
    const endpoint = this.azureEndpoint();
    if (!apiKey || !endpoint) throw new ServiceUnavailableException('Azure OpenAI Math OCR is not configured.');

    const controller = new AbortController();
    const timeoutMs = this.timeoutMs();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const requestBody = {
        ...body,
        model: this.config.get<string>('mathOcr.azureDeployment') ?? this.model(),
      };
      let res: Response;
      try {
        res = await fetch(`${endpoint}/openai/v1/responses?api-version=${encodeURIComponent(this.azureApiVersion())}`, {
          method: 'POST',
          headers: {
            'api-key': apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new GatewayTimeoutException(`Math OCR timed out after ${Math.round(timeoutMs / 1000)} seconds. Try a smaller or clearer image/PDF.`);
        }
        throw err;
      }
      const text = await res.text();
      if (!res.ok) throw new ServiceUnavailableException(`Azure OpenAI Math OCR failed (${res.status}): ${text.slice(0, 300)}`);
      try {
        return JSON.parse(text);
      } catch {
        throw new ServiceUnavailableException(`Azure OpenAI Math OCR returned non-JSON response: ${text.slice(0, 120)}`);
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  private outputText(response: any): string {
    if (typeof response.output_text === 'string') return response.output_text;
    const chunks = response.output?.flatMap((item: any) => item.content ?? []) ?? [];
    return chunks.map((chunk: any) => chunk.text ?? '').join('').trim();
  }

  private parseJson(text: string): Record<string, unknown> {
    try {
      return JSON.parse(text);
    } catch {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) return JSON.parse(match[0]);
      throw new ServiceUnavailableException('Azure OpenAI Math OCR returned invalid JSON.');
    }
  }

  private prompt(): string {
    return 'Convert this math image or PDF into clean text and LaTeX, like a Mathpix OCR result. Preserve all equations, symbols, line breaks, question labels, diagrams captions, and student work. Return only JSON with keys: text, latex, confidence. Use LaTeX delimiters \\( ... \\) for inline math and \\[ ... \\] for display math. confidence must be a number from 0 to 1, or null if uncertain.';
  }

  private model(): string {
    return this.config.get<string>('mathOcr.model') ?? 'gpt-5.4-mini';
  }

  private azureEndpoint(): string {
    return (this.config.get<string>('mathOcr.azureEndpoint') ?? '').replace(/\/$/, '');
  }

  private azureApiVersion(): string {
    return this.config.get<string>('mathOcr.azureApiVersion') ?? 'preview';
  }

  private timeoutMs(): number {
    return this.config.get<number>('mathOcr.timeoutMs') ?? 180000;
  }

  private formatError(err: unknown): string {
    if (err instanceof HttpException) {
      const response = err.getResponse();
      if (typeof response === 'string') return response;
      if (response && typeof response === 'object' && 'message' in response) {
        const message = (response as { message?: unknown }).message;
        return Array.isArray(message) ? message.join('; ') : String(message);
      }
    }
    if (err instanceof Error) return err.message;
    return String(err);
  }
}
