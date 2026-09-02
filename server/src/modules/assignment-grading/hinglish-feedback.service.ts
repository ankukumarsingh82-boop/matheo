import { createHash } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { ConceptualWeakness, StudentGradingReport } from './grading-summary.builder';
import { restoreMathSpans } from './hinglish-math-spans';
import { SarvamChatClient } from './sarvam-chat.client';

export const HINGLISH_UNAVAILABLE_WARNING = "Couldn't load Hinglish, showing English";
export const HINGLISH_REWRITE_BATCH_SIZE = 1;
/** Stop starting new Sarvam batches so the student request can return before the 90s client timeout. */
export const HINGLISH_REWRITE_BUDGET_MS = 75_000;

export type HinglishStyleError = 'sarvam_timeout' | 'sarvam_error' | 'parse_failed' | 'math_restore_failed';

const SYSTEM_PROMPT = `You rewrite CBSE mathematics homework feedback into WhatsApp-style Hinglish: romanized Hindi mixed with everyday English.

Rules:
- Keep the same meaning. Do not add or remove math advice.
- Use informal "tum" register.
- Keep English math jargon (related-rates, substitute, differentiation, notation, etc.).
- Copy every LaTeX/KaTeX math span BYTE-FOR-BYTE from the input. Do not translate inside \\( \\), \\[ \\], $ $, or $$ $$. Do not rewrite \\text{cm}^2 as cm2 or native-script units.
- Rewrite only feedback, description, evidence, and remediation.
- Return JSON only, no markdown fences, matching:
{"items":[{"questionNumber":"1","feedback":"...","conceptualWeaknesses":[{"description":"...","evidence":"...","remediation":"..."}]}]}`;

export type HinglishWeaknessText = {
  description: string;
  evidence?: string;
  remediation?: string;
};

export type HinglishItemRewrite = {
  overallFeedback: string;
  conceptualWeaknesses: HinglishWeaknessText[];
};

export type HinglishApplyResult = {
  report: StudentGradingReport;
  style: 'en' | 'hinglish';
  warning?: string;
  error?: HinglishStyleError;
};

type GradeRow = {
  id: string;
  questionNumber: string;
  marking: unknown;
};

type HinglishMiss = {
  grade: GradeRow;
  hash: string;
  feedback: string;
  weaknesses: ConceptualWeakness[];
};

type CachedHinglish = {
  sourceHash: string;
  model: string;
  generatedAt: string;
  overallFeedback: string;
  conceptualWeaknesses: HinglishWeaknessText[];
};

@Injectable()
export class HinglishFeedbackService {
  private readonly logger = new Logger(HinglishFeedbackService.name);
  private readonly inflight = new Map<string, Promise<HinglishApplyResult>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly sarvam: SarvamChatClient,
  ) {}

  isAvailable(): boolean {
    return this.sarvam.isConfigured();
  }

  async applyToReport(input: {
    submissionId: string;
    grades: GradeRow[];
    report: StudentGradingReport;
  }): Promise<HinglishApplyResult> {
    if (!this.isAvailable()) {
      return { report: input.report, style: 'en' };
    }

    const existing = this.inflight.get(input.submissionId);
    if (existing) return existing;

    const run = this.applyToReportUnqueued(input).finally(() => {
      this.inflight.delete(input.submissionId);
    });
    this.inflight.set(input.submissionId, run);
    return run;
  }

  private async applyToReportUnqueued(input: {
    submissionId: string;
    grades: GradeRow[];
    report: StudentGradingReport;
  }): Promise<HinglishApplyResult> {
    try {
      const byNumber = new Map(input.report.items.map((item) => [item.questionNumber, item]));
      const cachedByNumber = new Map<string, HinglishItemRewrite>();
      const misses: HinglishMiss[] = [];

      for (const grade of input.grades) {
        const item = byNumber.get(grade.questionNumber);
        const feedback = item?.feedback ?? '';
        const weaknesses = item?.conceptualWeaknesses ?? [];
        if (!feedback.trim() && weaknesses.length === 0) continue;

        const hash = hashEnglishFeedback(feedback, weaknesses);
        const cached = readHinglishCache(asMarkingObject(grade.marking), hash);
        if (cached) {
          cachedByNumber.set(grade.questionNumber, cached);
          continue;
        }
        misses.push({ grade, hash, feedback, weaknesses });
      }

      const lastError =
        misses.length > 0
          ? await this.rewriteMissesInBatches(input.submissionId, misses, cachedByNumber)
          : undefined;

      if (cachedByNumber.size === 0) {
        return {
          report: input.report,
          style: 'en',
          warning: misses.length > 0 ? HINGLISH_UNAVAILABLE_WARNING : undefined,
          error: misses.length > 0 ? (lastError ?? 'sarvam_error') : undefined,
        };
      }

      return {
        report: overlayHinglishOnReport(input.report, cachedByNumber),
        style: 'hinglish',
      };
    } catch (error) {
      const classified = classifyHinglishError(error);
      this.logger.warn(
        `Hinglish rewrite failed submission=${input.submissionId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return {
        report: input.report,
        style: 'en',
        warning: HINGLISH_UNAVAILABLE_WARNING,
        error: classified,
      };
    }
  }

  private async rewriteMissesInBatches(
    submissionId: string,
    misses: HinglishMiss[],
    cachedByNumber: Map<string, HinglishItemRewrite>,
  ): Promise<HinglishStyleError | undefined> {
    let lastError: HinglishStyleError | undefined;
    const started = Date.now();
    const batches = chunkArray(misses, HINGLISH_REWRITE_BATCH_SIZE);

    for (let i = 0; i < batches.length; i += 1) {
      if (i > 0 && Date.now() - started >= HINGLISH_REWRITE_BUDGET_MS) {
        this.logger.warn(
          `Hinglish rewrite budget reached submission=${submissionId} cached=${cachedByNumber.size} remaining=${
            batches.length - i
          }`,
        );
        break;
      }

      const batch = batches[i];
      const questions = batch.map((miss) => miss.grade.questionNumber).join(',');
      try {
        const generated = await this.rewriteItems(batch);
        let restoredAny = false;
        for (const miss of batch) {
          const raw = generated.get(miss.grade.questionNumber);
          if (!raw) continue;
          const restored = restoreItemRewrite(miss.feedback, miss.weaknesses, raw);
          if (!restored) continue;
          restoredAny = true;
          cachedByNumber.set(miss.grade.questionNumber, restored);
          await this.persistCache(miss.grade, miss.hash, restored);
        }
        if (!restoredAny) {
          lastError = generated.size === 0 ? 'parse_failed' : 'math_restore_failed';
          this.logger.warn(
            `Hinglish rewrite empty submission=${submissionId} batch=${i + 1}/${batches.length} questions=${questions} reason=${lastError}`,
          );
        }
      } catch (error) {
        lastError = classifyHinglishError(error);
        this.logger.warn(
          `Hinglish rewrite failed submission=${submissionId} batch=${i + 1}/${batches.length} questions=${questions}: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      }
    }

    return lastError;
  }

  private async rewriteItems(
    misses: Array<{ grade: GradeRow; feedback: string; weaknesses: ConceptualWeakness[] }>,
  ): Promise<Map<string, HinglishItemRewrite>> {
    const payload = {
      items: misses.map((miss) => ({
        questionNumber: miss.grade.questionNumber,
        feedback: miss.feedback,
        conceptualWeaknesses: miss.weaknesses.map((weakness) => ({
          description: weakness.description ?? '',
          evidence: weakness.evidence ?? '',
          remediation: weakness.remediation ?? '',
        })),
      })),
    };

    const text = await this.sarvam.complete([
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: `Rewrite these grading items. Return JSON only.\n${JSON.stringify(payload)}`,
      },
    ]);

    return parseRewriteResponse(text);
  }

  private async persistCache(grade: GradeRow, hash: string, rewrite: HinglishItemRewrite): Promise<void> {
    const marking = asMarkingObject(grade.marking);
    const localized =
      marking.localized && typeof marking.localized === 'object' && !Array.isArray(marking.localized)
        ? { ...(marking.localized as Record<string, unknown>) }
        : {};
    const next: CachedHinglish = {
      sourceHash: hash,
      model: this.sarvam.model(),
      generatedAt: new Date().toISOString(),
      overallFeedback: rewrite.overallFeedback,
      conceptualWeaknesses: rewrite.conceptualWeaknesses,
    };
    const updated = {
      ...marking,
      localized: {
        ...localized,
        hinglish: next,
      },
    };
    await this.prisma.assignmentQuestionGrade.update({
      where: { id: grade.id },
      data: { marking: updated as Prisma.InputJsonValue },
    });
    grade.marking = updated;
  }
}

export function hashEnglishFeedback(feedback: string, weaknesses: ConceptualWeakness[]): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        feedback: feedback ?? '',
        weaknesses: (weaknesses ?? []).map((weakness) => ({
          description: weakness.description ?? '',
          evidence: weakness.evidence ?? '',
          remediation: weakness.remediation ?? '',
        })),
      }),
    )
    .digest('hex');
}

export function overlayHinglishOnReport(
  report: StudentGradingReport,
  byNumber: Map<string, HinglishItemRewrite>,
): StudentGradingReport {
  return {
    ...report,
    items: report.items.map((item) => {
      const rewrite = byNumber.get(item.questionNumber);
      if (!rewrite) return item;
      const englishWeaknesses = item.conceptualWeaknesses ?? [];
      return {
        ...item,
        feedback: rewrite.overallFeedback || item.feedback,
        conceptualWeaknesses: englishWeaknesses.map((weakness, index) => {
          const next = rewrite.conceptualWeaknesses[index];
          if (!next) return weakness;
          return {
            ...weakness,
            description: next.description || weakness.description,
            evidence: next.evidence || weakness.evidence,
            remediation: next.remediation || weakness.remediation,
          };
        }),
      };
    }),
  };
}

export function parseJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced?.[1] ?? trimmed).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('Sarvam response was not JSON');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

function parseRewriteResponse(text: string): Map<string, HinglishItemRewrite> {
  const parsed = parseJsonObject(text) as {
    items?: Array<{
      questionNumber?: unknown;
      feedback?: unknown;
      conceptualWeaknesses?: unknown;
    }>;
  };
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  const byNumber = new Map<string, HinglishItemRewrite>();
  for (const item of items) {
    const questionNumber = String(item.questionNumber ?? '').trim();
    if (!questionNumber) continue;
    byNumber.set(questionNumber, {
      overallFeedback: typeof item.feedback === 'string' ? item.feedback : '',
      conceptualWeaknesses: parseWeaknessTexts(item.conceptualWeaknesses),
    });
  }
  return byNumber;
}

function parseWeaknessTexts(raw: unknown): HinglishWeaknessText[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => {
    const row = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
    return {
      description: typeof row.description === 'string' ? row.description : '',
      evidence: typeof row.evidence === 'string' ? row.evidence : '',
      remediation: typeof row.remediation === 'string' ? row.remediation : '',
    };
  });
}

function restoreItemRewrite(
  englishFeedback: string,
  englishWeaknesses: ConceptualWeakness[],
  raw: HinglishItemRewrite,
): HinglishItemRewrite | null {
  const feedback = restoreMathSpans(englishFeedback, raw.overallFeedback);
  if (feedback == null) return null;

  const conceptualWeaknesses: HinglishWeaknessText[] = [];
  for (let i = 0; i < englishWeaknesses.length; i += 1) {
    const english = englishWeaknesses[i];
    const candidate = raw.conceptualWeaknesses[i] ?? {
      description: '',
      evidence: '',
      remediation: '',
    };
    const description = restoreMathSpans(english.description ?? '', candidate.description);
    const evidence = restoreMathSpans(english.evidence ?? '', candidate.evidence ?? '');
    const remediation = restoreMathSpans(english.remediation ?? '', candidate.remediation ?? '');
    if (description == null || evidence == null || remediation == null) return null;
    conceptualWeaknesses.push({ description, evidence, remediation });
  }

  return { overallFeedback: feedback, conceptualWeaknesses };
}

function classifyHinglishError(error: unknown): HinglishStyleError {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/timed?\s*out|timeout/i.test(message)) return 'sarvam_timeout';
  if (/not JSON/i.test(message)) return 'parse_failed';
  return 'sarvam_error';
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  const step = Math.max(1, size);
  for (let i = 0; i < items.length; i += step) {
    batches.push(items.slice(i, i + step));
  }
  return batches;
}

function asMarkingObject(marking: unknown): Record<string, unknown> {
  if (marking && typeof marking === 'object' && !Array.isArray(marking)) {
    return { ...(marking as Record<string, unknown>) };
  }
  return {};
}

function readHinglishCache(marking: Record<string, unknown>, hash: string): HinglishItemRewrite | null {
  const localized = marking.localized;
  if (!localized || typeof localized !== 'object' || Array.isArray(localized)) return null;
  const hinglish = (localized as Record<string, unknown>).hinglish;
  if (!hinglish || typeof hinglish !== 'object' || Array.isArray(hinglish)) return null;
  const row = hinglish as Record<string, unknown>;
  if (row.sourceHash !== hash) return null;
  if (typeof row.overallFeedback !== 'string') return null;
  return {
    overallFeedback: row.overallFeedback,
    conceptualWeaknesses: parseWeaknessTexts(row.conceptualWeaknesses),
  };
}
