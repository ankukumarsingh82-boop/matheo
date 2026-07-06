import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Express } from 'express';
import { PDFParse } from 'pdf-parse';
import { AiService } from '../../infrastructure/ai/ai.service';
import { LlmProvider } from '../../infrastructure/ai/providers/llm.provider';
import { MathOcrService } from '../../infrastructure/math-ocr/math-ocr.service';
import type { ExtractedWorksheetQuestion } from './worksheet-section-builder';

const MIN_PDF_TEXT_CHARS = 20;

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PAGES = 10;
const MAX_QUESTIONS = 30;

const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const PDF_MIME = 'application/pdf';

const EXTRACT_SCHEMA = `{
  "question_number": "1",
  "body": "question stem ONLY (no option lines if listed separately)",
  "page_number": 1,
  "question_type": "mcq|short_answer|long_answer|case_study",
  "difficulty": "EASY|MEDIUM|HARD",
  "options": [{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}]
}`;

const EXTRACT_SYSTEM = `You extract individual math/physics questions from worksheets or exam pages.
Return ONLY a JSON array (no markdown). Each item:
${EXTRACT_SCHEMA}
Rules:
- If (A)(B)(C)(D) or A. B. C. D. options exist → question_type MUST be mcq and include all 4 options in the options array
- Put the question stem in body WITHOUT repeating option lines when options are listed separately
- Split numbered items into separate questions
- Preserve LaTeX math notation ($...$)
- Skip headers and watermarks`;

type RawExtracted = {
  question_number?: string | number;
  body?: string;
  stem?: string;
  question?: string;
  text?: string;
  question_type?: string;
  options?: Array<{ key: string; text: string }>;
};

@Injectable()
export class WorksheetExtractService {
  private readonly logger = new Logger(WorksheetExtractService.name);

  constructor(
    private readonly ai: AiService,
    private readonly llm: LlmProvider,
    private readonly mathOcr: MathOcrService,
  ) {}

  async extractQuestionsFromUpload(
    buffer: Buffer,
    mimeType: string,
    fileName: string,
    userId: string,
  ): Promise<ExtractedWorksheetQuestion[]> {
    if (buffer.length > MAX_BYTES) {
      throw new Error(`File too large. Maximum size is ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`);
    }

    const sourceFile = fileName || 'upload';
    let raw: RawExtracted[] = [];

    if (IMAGE_MIMES.has(mimeType)) {
      if (!this.llm.isReady()) {
        throw new Error(`LLM_PROVIDER_NOT_CONFIGURED: ${this.llm.configurationMessage()}`);
      }
      raw = await this.extractFromImage(buffer, mimeType, sourceFile, userId);
    } else if (mimeType === PDF_MIME || fileName.toLowerCase().endsWith('.pdf')) {
      raw = await this.extractFromPdf(buffer, sourceFile, userId);
    } else {
      throw new Error('Unsupported file type. Upload a PDF or image (JPG, PNG, WEBP).');
    }

    const questions = this.normalizeExtracted(raw, sourceFile);
    if (!questions.length) {
      throw new Error('No questions detected in the uploaded file.');
    }
    return questions;
  }

  private async extractFromImage(
    buffer: Buffer,
    mimeType: string,
    sourceFile: string,
    userId: string,
  ): Promise<RawExtracted[]> {
    const response = await this.llm.generate({
      system: EXTRACT_SYSTEM,
      prompt: `Source file: ${sourceFile}\n\nExtract every question from this worksheet image. Return JSON array only.`,
      imageBase64: buffer.toString('base64'),
      imageMimeType: mimeType,
      temperature: 0.2,
      maxTokens: 4000,
      jsonObject: false,
    });
    return this.parseExtractedJson(response.text, sourceFile);
  }

  private async extractFromPdf(buffer: Buffer, sourceFile: string, userId: string): Promise<RawExtracted[]> {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const out = await parser.getText({});
      const pageCount = out.pages?.length ?? out.total ?? 0;
      if (pageCount > MAX_PAGES) {
        throw new Error(`PDF has ${pageCount} pages. Maximum allowed is ${MAX_PAGES}.`);
      }

      const text = this.joinPdfText(out);
      if (text.length >= MIN_PDF_TEXT_CHARS) {
        return this.extractQuestionsFromPdfText(text, sourceFile, userId);
      }

      if (!this.llm.isReady()) {
        throw new Error(
          `LLM_PROVIDER_NOT_CONFIGURED: This PDF has little readable text (it may be scanned). ` +
            `Photo and scan uploads need Azure OpenAI vision. ${this.llm.configurationMessage()}`,
        );
      }

      this.logger.log(`PDF "${sourceFile}" has little text — using vision/OCR extraction`);
      return this.extractFromScannedPdf(parser, buffer, sourceFile, userId, pageCount);
    } finally {
      await parser.destroy();
    }
  }

  private joinPdfText(out: { pages?: Array<{ text?: string }>; text?: string }): string {
    const fromPages = (out.pages ?? []).map((page) => page.text ?? '').join('\n\n').trim();
    const combined = (out.text ?? '').trim();
    return combined.length > fromPages.length ? combined : fromPages;
  }

  private async extractQuestionsFromPdfText(
    text: string,
    sourceFile: string,
    userId: string,
  ): Promise<RawExtracted[]> {
    if (!this.llm.isReady()) {
      this.logger.warn('LLM not configured — using basic PDF text extraction for worksheet upload');
      const heuristic = this.extractHeuristicFromText(text);
      if (heuristic.length) return heuristic;
      throw new Error(`LLM_PROVIDER_NOT_CONFIGURED: ${this.llm.configurationMessage()}`);
    }

    const response = await this.ai.generateText(
      {
        system: EXTRACT_SYSTEM,
        prompt: `Source file: ${sourceFile}\n\nExtract all questions from this PDF text:\n\n${text.slice(0, 12000)}`,
        temperature: 0.2,
        maxTokens: 4000,
      },
      { userId, allowStale: false },
    );
    return this.parseExtractedJson(response.text, sourceFile);
  }

  private async extractFromScannedPdf(
    parser: PDFParse,
    buffer: Buffer,
    sourceFile: string,
    userId: string,
    pageCount: number,
  ): Promise<RawExtracted[]> {
    const ocrText = await this.tryOcrPdfText(buffer, sourceFile);
    if (ocrText.length >= MIN_PDF_TEXT_CHARS) {
      try {
        return await this.extractQuestionsFromPdfText(ocrText, sourceFile, userId);
      } catch (error) {
        this.logger.warn(
          `LLM parse of OCR text failed for ${sourceFile}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }

    return this.extractFromPdfPageScreenshots(parser, sourceFile, userId, pageCount);
  }

  private async tryOcrPdfText(buffer: Buffer, sourceFile: string): Promise<string> {
    try {
      const ocr = await this.mathOcr.extract({
        buffer,
        mimetype: PDF_MIME,
        originalname: sourceFile,
      } as Express.Multer.File);
      return (ocr.text ?? ocr.latex ?? '').trim();
    } catch (error) {
      this.logger.warn(
        `PDF OCR fallback unavailable for ${sourceFile}: ${error instanceof Error ? error.message : error}`,
      );
      return '';
    }
  }

  private async extractFromPdfPageScreenshots(
    parser: PDFParse,
    sourceFile: string,
    userId: string,
    pageCount: number,
  ): Promise<RawExtracted[]> {
    const limit = Math.min(Math.max(pageCount, 1), MAX_PAGES);
    const shots = await parser.getScreenshot({ first: limit, scale: 1.5 });
    const pages = shots.pages ?? [];
    if (!pages.length) {
      throw new Error('Could not render this PDF for vision extraction.');
    }

    const merged: RawExtracted[] = [];
    for (const page of pages) {
      if (!page.data?.length) continue;
      const pageQuestions = await this.extractFromImage(
        Buffer.from(page.data),
        'image/png',
        `${sourceFile} (page ${page.pageNumber})`,
        userId,
      );
      merged.push(...pageQuestions);
    }

    if (!merged.length) {
      throw new Error('No questions detected after vision extraction from this PDF.');
    }
    return merged.slice(0, MAX_QUESTIONS);
  }

  private extractHeuristicFromText(text: string): RawExtracted[] {
    const normalized = text.replace(/\r\n/g, '\n').trim();
    const blocks = normalized.split(/\n(?=\s*\d+[\.\)]\s+)/).map((block) => block.trim()).filter(Boolean);
    const candidates = blocks.length > 1
      ? blocks
      : normalized.split(/\n{2,}/).map((block) => block.trim()).filter((block) => block.length > 20);

    return candidates
      .map((block, index) => {
        const numbered = block.match(/^\s*(\d+)[\.\)]\s*([\s\S]*)$/);
        const body = (numbered?.[2] ?? block).trim();
        return {
          question_number: numbered?.[1] ?? String(index + 1),
          body,
          question_type: this.inferQuestionType(body),
        };
      })
      .filter((item) => item.body.length > 10)
      .slice(0, MAX_QUESTIONS);
  }

  private inferQuestionType(body: string): string {
    const optionMatches = body.match(/\([A-D]\)/g) ?? [];
    if (optionMatches.length >= 3) return 'mcq';
    if (body.length > 280) return 'long_answer';
    return 'short_answer';
  }

  private parseExtractedJson(raw: string, sourceFile: string): RawExtracted[] {
    const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    if (!cleaned) {
      throw new Error('AI returned an empty response. Try a clearer image or PDF.');
    }

    let parsed: RawExtracted[] = [];
    for (const attempt of [cleaned, raw.trim()]) {
      try {
        const json = JSON.parse(attempt) as unknown;
        parsed = this.unwrapExtractedArray(json);
        if (parsed.length) break;
      } catch {
        // try next
      }
    }

    if (!parsed.length) {
      throw new Error('Could not parse extracted questions from the file. Try a clearer image or PDF.');
    }

    return parsed
      .map((item) => ({
        ...item,
        body: (item.body ?? item.stem ?? item.question ?? item.text ?? '').trim(),
      }))
      .filter((item) => item.body.length > 10)
      .slice(0, MAX_QUESTIONS);
  }

  private unwrapExtractedArray(json: unknown): RawExtracted[] {
    if (Array.isArray(json)) return json as RawExtracted[];
    if (json && typeof json === 'object') {
      const obj = json as Record<string, unknown>;
      for (const key of ['questions', 'items', 'data', 'results']) {
        if (Array.isArray(obj[key])) return obj[key] as RawExtracted[];
      }
      if (typeof obj.body === 'string' || typeof obj.stem === 'string') {
        return [obj as RawExtracted];
      }
    }
    return [];
  }

  private normalizeExtracted(raw: RawExtracted[], sourceFile: string): ExtractedWorksheetQuestion[] {
    return raw.map((item, index) => {
      const options = this.resolveMcqOptions(item);
      const questionType = options.length >= 4 ? 'mcq' : (item.question_type ?? 'short_answer');
      return {
        id: randomUUID(),
        body: item.body ?? '',
        questionType,
        options: options.length >= 4 ? options : undefined,
        questionNumber: String(item.question_number ?? index + 1),
        marks: undefined,
      };
    });
  }

  private resolveMcqOptions(item: RawExtracted): Array<{ key: string; text: string }> {
    if (item.options?.length && item.options.length >= 4) {
      return item.options.slice(0, 4);
    }
    const options: Array<{ key: string; text: string }> = [];
    const body = item.body ?? '';
    const re = /\(([A-D])\)\s*([^\n(]+)/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(body)) !== null) {
      options.push({ key: match[1], text: match[2].trim().slice(0, 500) });
    }
    return options.slice(0, 4);
  }
}
