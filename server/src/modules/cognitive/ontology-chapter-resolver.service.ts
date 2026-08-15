import { Injectable, Logger } from '@nestjs/common';
import { LlmProvider } from '../../infrastructure/ai/providers/llm.provider';
import { tokenize } from './ontology-mastery.math';

export type ClassChapterOption = {
  chapterCode: string;
  titleEn: string;
  grade: number;
};

export type ChapterResolveResult = {
  chapterCode: string | null;
  chapterTitle: string | null;
  confidence: number;
  usedLlm: boolean;
  reasonCode: string;
};

const MIN_ACCEPT_CONFIDENCE = 0.55;

@Injectable()
export class OntologyChapterResolverService {
  private readonly logger = new Logger(OntologyChapterResolverService.name);

  constructor(private readonly llm: LlmProvider) {}

  async resolve(input: {
    questionPrompt: string;
    markingSummary?: string | null;
    studentWork?: string | null;
    chapters: ClassChapterOption[];
  }): Promise<ChapterResolveResult> {
    if (!input.chapters.length) {
      return {
        chapterCode: null,
        chapterTitle: null,
        confidence: 0,
        usedLlm: false,
        reasonCode: 'UNKNOWN_CHAPTER_NO_CLASS_CURRICULUM',
      };
    }

    const byCode = new Map(input.chapters.map((c) => [c.chapterCode, c]));
    const heuristic = this.heuristicResolve(input.questionPrompt, input.markingSummary, input.chapters);

    if (this.llm.isReady()) {
      try {
        const llmResult = await this.llmResolve(input, byCode);
        if (llmResult.chapterCode && llmResult.confidence >= MIN_ACCEPT_CONFIDENCE) {
          return llmResult;
        }
        if (heuristic.chapterCode && heuristic.confidence >= MIN_ACCEPT_CONFIDENCE) {
          return { ...heuristic, reasonCode: 'CHAPTER_HEURISTIC_AFTER_LLM_WEAK' };
        }
        return llmResult.chapterCode
          ? llmResult
          : {
              chapterCode: null,
              chapterTitle: null,
              confidence: llmResult.confidence,
              usedLlm: true,
              reasonCode: 'UNKNOWN_CHAPTER_LLM_UNRESOLVED',
            };
      } catch (err) {
        this.logger.warn(
          `Chapter LLM resolve failed; using heuristic: ${(err as Error).message}`,
        );
      }
    }

    if (heuristic.chapterCode && heuristic.confidence >= MIN_ACCEPT_CONFIDENCE) {
      return heuristic;
    }

    return {
      chapterCode: null,
      chapterTitle: null,
      confidence: heuristic.confidence,
      usedLlm: false,
      reasonCode: 'UNKNOWN_CHAPTER',
    };
  }

  private heuristicResolve(
    questionPrompt: string,
    markingSummary: string | null | undefined,
    chapters: ClassChapterOption[],
  ): ChapterResolveResult {
    const query = tokenize([questionPrompt, markingSummary ?? ''].join(' '));
    if (!query.length) {
      return {
        chapterCode: null,
        chapterTitle: null,
        confidence: 0,
        usedLlm: false,
        reasonCode: 'UNKNOWN_CHAPTER',
      };
    }

    let best: { chapter: ClassChapterOption; score: number } | null = null;
    for (const ch of chapters) {
      const titleTokens = tokenize(ch.titleEn);
      if (!titleTokens.length) continue;
      const hit = titleTokens.filter((t) => query.includes(t)).length;
      const score = hit / titleTokens.length;
      if (!best || score > best.score) best = { chapter: ch, score };
    }

    if (!best || best.score < 0.34) {
      return {
        chapterCode: null,
        chapterTitle: null,
        confidence: best?.score ?? 0,
        usedLlm: false,
        reasonCode: 'UNKNOWN_CHAPTER',
      };
    }

    return {
      chapterCode: best.chapter.chapterCode,
      chapterTitle: best.chapter.titleEn,
      confidence: Math.min(0.84, 0.4 + best.score * 0.5),
      usedLlm: false,
      reasonCode: 'CHAPTER_HEURISTIC_TITLE',
    };
  }

  private async llmResolve(
    input: {
      questionPrompt: string;
      markingSummary?: string | null;
      studentWork?: string | null;
      chapters: ClassChapterOption[];
    },
    byCode: Map<string, ClassChapterOption>,
  ): Promise<ChapterResolveResult> {
    const chapterList = input.chapters
      .map((c) => `${c.chapterCode} | ${c.titleEn}`)
      .join('\n');

    const prompt = `Pick the single best NCERT math chapter for this graded question.
Use ONLY a chapterCode from the candidate list for this student's class.
Return JSON only:
{
  "chapterCode": "C6-CH.." | null,
  "confidence": 0-1,
  "rationale": "short"
}
Rules:
- If the question clearly belongs to one chapter, return that chapterCode.
- If mixed or unclear, return chapterCode=null and low confidence.
- Never invent chapter codes.

CANDIDATE CHAPTERS:
${chapterList}

QUESTION:
${input.questionPrompt.slice(0, 1200)}

STUDENT WORK:
${(input.studentWork ?? '').slice(0, 600)}

MARKING:
${(input.markingSummary ?? '').slice(0, 800)}
`;

    const res = await this.llm.generate({
      prompt,
      system: 'You map homework questions to a closed chapter list. JSON only.',
      maxTokens: 300,
      temperature: 0,
      jsonObject: true,
    });

    const parsed = this.parseJson(res.text);
    const rawCode = typeof parsed.chapterCode === 'string' ? parsed.chapterCode.trim() : null;
    const confidence =
      typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
        ? Math.max(0, Math.min(1, parsed.confidence))
        : 0;

    if (!rawCode || !byCode.has(rawCode)) {
      return {
        chapterCode: null,
        chapterTitle: null,
        confidence,
        usedLlm: true,
        reasonCode: 'UNKNOWN_CHAPTER_LLM_UNRESOLVED',
      };
    }

    const ch = byCode.get(rawCode)!;
    return {
      chapterCode: ch.chapterCode,
      chapterTitle: ch.titleEn,
      confidence,
      usedLlm: true,
      reasonCode: 'CHAPTER_LLM',
    };
  }

  private parseJson(text: string): Record<string, unknown> {
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    try {
      return JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) throw new Error(`Chapter LLM returned non-JSON (${cleaned.slice(0, 80)}…)`);
      return JSON.parse(match[0]) as Record<string, unknown>;
    }
  }
}
