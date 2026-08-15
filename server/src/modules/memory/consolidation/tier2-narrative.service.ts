import { Injectable, Logger } from '@nestjs/common';
import { MemoryNoteTier } from '@prisma/client';
import { LlmProvider } from '../../../infrastructure/ai/providers/llm.provider';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { TIER2_PROMPT_VERSION } from './consolidation.constants';

@Injectable()
export class Tier2NarrativeService {
  private readonly logger = new Logger(Tier2NarrativeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmProvider,
  ) {}

  async regenerateChapterNote(input: {
    userId: string;
    chapterCode: string;
  }): Promise<{ noteId: string | null; generated: boolean }> {
    const patterns = await this.prisma.studentConsolidatedPattern.findMany({
      where: { userId: input.userId, chapterCode: input.chapterCode },
      orderBy: [{ occurrenceCount: 'desc' }, { updatedAt: 'desc' }],
      take: 20,
    });
    if (!patterns.length) {
      return { noteId: null, generated: false };
    }

    const chapterConcepts = await this.prisma.ontologyConcept.findMany({
      where: { chapterCode: input.chapterCode, status: 'active' },
      select: { conceptId: true, conceptCode: true, conceptName: true },
    });
    const conceptIds = chapterConcepts.map((c) => c.conceptId);

    const [masteries, miscStates, strengthStates, chapter] = await Promise.all([
      conceptIds.length
        ? this.prisma.studentConceptMastery.findMany({
            where: { userId: input.userId, conceptId: { in: conceptIds } },
            include: { concept: { select: { conceptCode: true, conceptName: true } } },
            orderBy: { mastery: 'asc' },
            take: 12,
          })
        : Promise.resolve([]),
      this.prisma.studentMisconceptionState.findMany({
        where: { userId: input.userId, activation: { gt: 0.15 } },
        include: { misconception: { select: { misconceptionCode: true, label: true } } },
        orderBy: { activation: 'desc' },
        take: 10,
      }),
      this.prisma.studentStrengthState.findMany({
        where: { userId: input.userId, activation: { gt: 0.15 } },
        include: { strength: { select: { strengthCode: true, label: true } } },
        orderBy: { activation: 'desc' },
        take: 8,
      }),
      this.prisma.ontologyChapter.findUnique({
        where: { chapterCode: input.chapterCode },
        select: { titleEn: true },
      }),
    ]);

    const patternPayload = patterns.map((p) => ({
      id: p.id,
      type: p.patternType,
      relatedIds: p.relatedIds,
      occurrenceCount: p.occurrenceCount,
      confidence: p.confidence,
    }));

    const semanticPayload = {
      weakConcepts: masteries.map((m) => ({
        code: m.concept.conceptCode,
        name: m.concept.conceptName,
        mastery: m.mastery,
      })),
      misconceptions: miscStates.map((m) => ({
        code: m.misconception.misconceptionCode,
        label: m.misconception.label,
        activation: m.activation,
      })),
      strengths: strengthStates.map((s) => ({
        code: s.strength.strengthCode,
        label: s.strength.label,
        activation: s.activation,
      })),
    };

    let noteText: string | null = null;
    let usedLlm = false;

    if (this.llm.isReady()) {
      try {
        noteText = await this.generateWithLlm({
          chapterCode: input.chapterCode,
          chapterTitle: chapter?.titleEn ?? input.chapterCode,
          patterns: patternPayload,
          semantic: semanticPayload,
        });
        usedLlm = true;
      } catch (err) {
        this.logger.warn(`Tier2 LLM failed: ${(err as Error).message}`);
      }
    }

    if (!noteText) {
      noteText = this.templateFallback(
        chapter?.titleEn ?? input.chapterCode,
        patternPayload,
        semanticPayload,
      );
    }

    await this.prisma.studentMemoryNote.updateMany({
      where: {
        userId: input.userId,
        tier: MemoryNoteTier.chapter,
        chapterCode: input.chapterCode,
        isCurrent: true,
      },
      data: { isCurrent: false },
    });

    const note = await this.prisma.studentMemoryNote.create({
      data: {
        userId: input.userId,
        tier: MemoryNoteTier.chapter,
        chapterCode: input.chapterCode,
        noteText,
        isCurrent: true,
        sourceConsolidationIds: patterns.map((p) => p.id),
        metadata: {
          promptVersion: TIER2_PROMPT_VERSION,
          usedLlm,
          patternCount: patterns.length,
        },
      },
    });

    return { noteId: note.id, generated: true };
  }

  private async generateWithLlm(input: {
    chapterCode: string;
    chapterTitle: string;
    patterns: Array<{
      id: string;
      type: string;
      relatedIds: string[];
      occurrenceCount: number;
      confidence: number;
    }>;
    semantic: {
      weakConcepts: Array<{ code: string; name: string; mastery: number }>;
      misconceptions: Array<{ code: string; label: string; activation: number }>;
      strengths: Array<{ code: string; label: string; activation: number }>;
    };
  }): Promise<string> {
    const prompt = `You write a short Tier-2 student memory note for ONE math chapter.
Return plain text only (3-8 sentences). No markdown headings.
Rules:
- ONLY use facts from the consolidated patterns and semantic snapshot below.
- Do NOT invent errors, strengths, or episodes not listed.
- Prefer actionable teacher/tutor guidance for personalization.
- Mention the chapter by name once.
- If patterns cite relatedIds that look like error codes, treat them as misconception/error families.

CHAPTER: ${input.chapterTitle} (${input.chapterCode})

CONSOLIDATED PATTERNS (JSON):
${JSON.stringify(input.patterns, null, 2)}

SEMANTIC SNAPSHOT (JSON):
${JSON.stringify(input.semantic, null, 2)}
`;

    const res = await this.llm.generate({
      prompt,
      system:
        'You write concise, evidence-grounded student memory notes for math tutoring personalization. Never invent facts.',
      temperature: 0.2,
      maxTokens: 500,
    });
    const text = (res.text ?? '').trim();
    if (!text) throw new Error('Empty Tier2 LLM response');
    return text.slice(0, 4000);
  }

  private templateFallback(
    chapterTitle: string,
    patterns: Array<{ type: string; relatedIds: string[]; occurrenceCount: number }>,
    semantic: {
      weakConcepts: Array<{ code: string; name: string; mastery: number }>;
      misconceptions: Array<{ code: string; label: string }>;
    },
  ): string {
    const bits: string[] = [`In ${chapterTitle}, consolidation found ${patterns.length} pattern(s).`];
    for (const p of patterns.slice(0, 4)) {
      bits.push(
        `Pattern ${p.type} involving ${p.relatedIds.join(', ') || 'n/a'} appeared across ${p.occurrenceCount} episode(s).`,
      );
    }
    if (semantic.weakConcepts[0]) {
      bits.push(
        `Currently weakest concept: ${semantic.weakConcepts[0].name} (${semantic.weakConcepts[0].code}).`,
      );
    }
    if (semantic.misconceptions[0]) {
      bits.push(`Active misconception signal: ${semantic.misconceptions[0].label}.`);
    }
    bits.push('Use these confirmed multi-episode patterns when personalizing feedback; do not overfit to a single attempt.');
    return bits.join(' ');
  }
}
