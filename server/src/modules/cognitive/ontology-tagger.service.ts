import { Injectable, Logger } from '@nestjs/common';
import { LlmProvider } from '../../infrastructure/ai/providers/llm.provider';
import {
  normalizeBloom,
  normalizeDifficulty,
  overlapScore,
  tokenize,
  type BloomLevel,
  type QuestionDifficulty,
} from './ontology-mastery.math';
import type { OntologyPool } from './ontology-catalog.service';
import {
  heuristicExactMisconceptions,
  pinErrorAlignedMisconceptions,
  reconcileExactMisconceptions,
} from './ontology-misc-reconcile';

export type OntologyTagResult = {
  difficulty: QuestionDifficulty;
  bloomLevel: BloomLevel;
  concepts: Array<{ conceptId: string; weight: number }>;
  skills: Array<{ skillId: string; weight: number }>;
  misconceptions: Array<{ misconceptionId: string; weight: number }>;
  strengths: Array<{ strengthId: string; weight: number }>;
  confidence: number;
  reasonCode: string;
  rationale: string;
  unknown: boolean;
  /** Student erred but no exact closed-set misconception — human must assign bucket. */
  miscUnknown?: boolean;
  rejectedMisconceptionIds?: string[];
  usedLlm: boolean;
};

export type TaggingInput = {
  questionPrompt: string;
  studentWork?: string | null;
  markingSummary: string;
  performanceRatio: number;
  errorCodes: string[];
  seoSummary: string;
  pool: OntologyPool;
};

const AUTO_APPLY_THRESHOLD = 0.55;
/** Cap so pipeline enqueues OntologyTagReview for UNKNOWN misc. */
const REVIEW_FORCE_CONFIDENCE = 0.54;

@Injectable()
export class OntologyTaggerService {
  private readonly logger = new Logger(OntologyTaggerService.name);

  constructor(private readonly llm: LlmProvider) {}

  get autoApplyThreshold(): number {
    return AUTO_APPLY_THRESHOLD;
  }

  async tag(input: TaggingInput): Promise<OntologyTagResult> {
    if (!input.pool.concepts.length && !input.pool.skills.length) {
      return {
        difficulty: 'medium',
        bloomLevel: 'apply',
        concepts: [],
        skills: [],
        misconceptions: [],
        strengths: [],
        confidence: 0,
        reasonCode: 'UNKNOWN_EMPTY_POOL',
        rationale: 'No ontology candidates in chapter or class-wide pool.',
        unknown: true,
        usedLlm: false,
      };
    }

    const heuristic = this.heuristicTag(input);

    if (this.llm.isReady()) {
      try {
        const llmTag = await this.llmTag(input, heuristic);
        if (llmTag) return llmTag;
      } catch (err) {
        this.logger.warn(`Ontology LLM tag failed; using heuristic: ${(err as Error).message}`);
      }
    }

    return heuristic;
  }

  private studentErred(input: TaggingInput): boolean {
    return input.errorCodes.length > 0 || input.performanceRatio < 0.85;
  }

  private finalizeMiscUnknown(
    base: OntologyTagResult,
    miscUnknown: boolean,
    rejectedIds: string[],
    reasonCode?: string,
  ): OntologyTagResult {
    if (!miscUnknown) {
      return { ...base, miscUnknown: false, rejectedMisconceptionIds: rejectedIds };
    }
    const hasBuckets = base.concepts.length > 0 || base.skills.length > 0;
    return {
      ...base,
      misconceptions: [],
      miscUnknown: true,
      rejectedMisconceptionIds: rejectedIds,
      reasonCode: reasonCode ?? 'UNKNOWN_MISC_NO_EXACT_MATCH',
      rationale: `${base.rationale} No exact misconception match; queued for human bucket assignment.`,
      // Keep concept/skill tags visible for review/apply; force review via confidence.
      confidence: Math.min(base.confidence, REVIEW_FORCE_CONFIDENCE),
      unknown: !hasBuckets,
    };
  }

  private heuristicTag(input: TaggingInput): OntologyTagResult {
    const query = tokenize(
      [input.questionPrompt, input.markingSummary, input.seoSummary, input.studentWork ?? ''].join(
        ' ',
      ),
    );

    // Exact code/alias only — never token-overlap closest-match misconceptions.
    const miscHits = heuristicExactMisconceptions(input.pool, input.errorCodes);
    const miscUnknown = miscHits.length === 0 && this.studentErred(input);

    const skillFromMisc = new Set(
      input.pool.skillMisc
        .filter((sm) => miscHits.some((m) => m.misconceptionId === sm.misconceptionId))
        .map((sm) => sm.skillId),
    );

    let skills = input.pool.skills
      .map((s) => ({
        skillId: s.skillId,
        weight:
          (skillFromMisc.has(s.skillId) ? 0.5 : 0) +
          overlapScore(query, `${s.skillName} ${s.learningOutcomeText ?? ''}`),
      }))
      .filter((x) => x.weight >= 0.1)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 2);

    if (!skills.length && skillFromMisc.size) {
      skills = [...skillFromMisc].slice(0, 2).map((skillId) => ({ skillId, weight: 0.6 }));
    }

    const conceptIdsFromSkills = new Set(
      skills
        .map((sk) => input.pool.skills.find((s) => s.skillId === sk.skillId)?.conceptId)
        .filter(Boolean) as string[],
    );

    let concepts = input.pool.concepts
      .map((c) => ({
        conceptId: c.conceptId,
        weight:
          (conceptIdsFromSkills.has(c.conceptId) ? 0.4 : 0) +
          (c.importanceWeight ?? 0.2) * 0.3 +
          overlapScore(query, `${c.conceptName} ${c.description ?? ''} ${c.aliases ?? ''}`),
      }))
      .filter((x) => x.weight >= 0.08)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 3);

    if (!concepts.length && conceptIdsFromSkills.size) {
      concepts = [...conceptIdsFromSkills].slice(0, 2).map((conceptId) => ({
        conceptId,
        weight: 0.55,
      }));
    }

    // Strengths from matched skills even on partial credit (not gated on 0.85).
    const strengths: Array<{ strengthId: string; weight: number }> = [];
    if (skills.length) {
      const seen = new Set<string>();
      for (const sk of skills) {
        for (const link of input.pool.skillStrength.filter((x) => x.skillId === sk.skillId)) {
          if (seen.has(link.strengthId)) continue;
          seen.add(link.strengthId);
          strengths.push({ strengthId: link.strengthId, weight: 0.7 });
        }
      }
    }

    const unknown = !concepts.length && !skills.length && !miscHits.length;
    const confidence = unknown
      ? 0.1
      : Math.min(
          0.85,
          0.35 +
            (concepts[0]?.weight ?? 0) * 0.3 +
            (skills[0]?.weight ?? 0) * 0.2 +
            (miscHits[0]?.weight ?? 0) * 0.15,
        );

    const base: OntologyTagResult = {
      difficulty: input.performanceRatio < 0.4 ? 'hard' : 'medium',
      bloomLevel: 'apply',
      concepts,
      skills,
      misconceptions: miscHits,
      strengths: strengths.slice(0, 2),
      confidence,
      reasonCode: unknown ? 'UNKNOWN_NO_MATCH' : 'HEURISTIC_OVERLAP',
      rationale: unknown
        ? 'No appropriate ontology bucket matched the evidence in chapter/class pool.'
        : `Heuristic exact-code tagging (pool=${input.pool.poolScope}).`,
      unknown,
      usedLlm: false,
    };

    return this.finalizeMiscUnknown(
      base,
      miscUnknown,
      [],
      miscUnknown ? 'UNKNOWN_MISC_NO_EXACT_MATCH' : undefined,
    );
  }

  private extractJsonObject(raw: string): Record<string, unknown> {
    const cleaned = (raw ?? '')
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    if (!cleaned) throw new Error('LLM returned empty content');
    try {
      return JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) throw new Error(`LLM returned non-JSON content (${cleaned.slice(0, 80)}…)`);
      return JSON.parse(match[0]) as Record<string, unknown>;
    }
  }

  private async llmTag(
    input: TaggingInput,
    fallback: OntologyTagResult,
  ): Promise<OntologyTagResult | null> {
    // Keep closed-set lists short: class-wide pools are huge and gpt-5-mini
    // spends completion budget on reasoning before emitting JSON.
    const conceptList = input.pool.concepts
      .slice(0, 25)
      .map((c) => `${c.conceptId}|${c.conceptCode}|${c.conceptName}`)
      .join('\n');
    const skillList = input.pool.skills
      .slice(0, 40)
      .map((s) => `${s.skillId}|${s.skillCode}|${s.skillName}|concept=${s.conceptId}`)
      .join('\n');
    // Pin errorCode-family miscs first so exact IDs (e.g. SIGN→M0103) are visible.
    // Do NOT auto-select them — LLM must assert misconceptionExact.
    const miscQuery = [
      input.seoSummary,
      input.markingSummary,
      input.studentWork ?? '',
      input.questionPrompt,
    ].join(' ');
    const miscCandidates = pinErrorAlignedMisconceptions(
      input.pool,
      input.errorCodes,
      40,
      miscQuery,
    );
    const miscList = miscCandidates
      .map(
        (m) =>
          `${m.misconceptionId}|${m.misconceptionCode}|${m.label}|mapsToErrorCode=${m.mapsToErrorCode ?? ''}|${(m.description ?? '').slice(0, 120)}`,
      )
      .join('\n');
    const strengthList = input.pool.strengths
      .slice(0, 25)
      .map((s) => `${s.strengthId}|${s.strengthCode}|${s.label}`)
      .join('\n');

    const prompt = `You tag ONE graded homework question onto a CLOSED ontology candidate list.
Return JSON only:
{
  "difficulty": "easy"|"medium"|"hard",
  "bloomLevel": "remember"|"understand"|"apply"|"analyze"|"evaluate"|"create",
  "concepts": [{"id":"C####","weight":0-1}],
  "skills": [{"id":"S####","weight":0-1}],
  "misconceptions": [{"id":"M####","weight":0-1}],
  "misconceptionExact": boolean,
  "strengths": [{"id":"ST####","weight":0-1}],
  "confidence": 0-1,
  "unknown": boolean,
  "rationale": "short"
}
Rules:
- Use ONLY ids from the candidate lists. Never invent ids.
- If nothing fits, set unknown=true and empty arrays.
- Prefer 1-2 skills, 1-3 concepts.
- Misconceptions: EXACT alignment only. If unsure, return "misconceptions": [] and "misconceptionExact": false.
- Never pick the "closest" or "nearest" misconception. Do not substitute a related bucket.
- Prefer a specific misconception whose label/description matches the SEO error notes over a generic same-family bucket (e.g. do not use a broad "inverse function error" when the note is about swapping x vs parameter t in differentiation).
- When multiple errorCodes are present, you may return up to 2 misconceptions covering distinct errors.
- Strengths: return when the student shows correct method/steps even if the final answer is incomplete or marks are partial. Do not require full marks.
- Do not tag sign/algebra slips as problem-interpretation.
- When errorCodes are present, only return misconception ids whose mapsToErrorCode/family exactly aligns with those codes; otherwise empty misconceptions and misconceptionExact=false.
- Set misconceptionExact=true ONLY when every returned misconception is an exact closed-set fit for the student error.
- Choose bloomLevel carefully from the 6 values (prove/derive often analyze; routine MCQ often apply).
- Performance ratio=${input.performanceRatio.toFixed(2)}; errorCodes=${JSON.stringify(input.errorCodes)}.

QUESTION:
${input.questionPrompt.slice(0, 1200)}

STUDENT WORK:
${(input.studentWork ?? '').slice(0, 800)}

MARKING:
${input.markingSummary.slice(0, 1000)}

SEO:
${input.seoSummary.slice(0, 800)}

CANDIDATE CONCEPTS:
${conceptList}

CANDIDATE SKILLS:
${skillList}

CANDIDATE MISCONCEPTIONS (errorCode-aligned listed first):
${miscList}

CANDIDATE STRENGTHS:
${strengthList}
`;

    // Do not force temperature — Azure gpt-5 / o-series deployments reject
    // non-default values and would otherwise fall back to heuristic Bloom=apply.
    // gpt-5-mini shares max_completion_tokens with reasoning, so budget high.
    const res = await this.llm.generate({
      prompt,
      system:
        'You are a curriculum ontology tagger for CBSE/NCERT maths. Output valid JSON only. Never invent ids. Misconceptions must be exact matches only — never closest/nearest substitutes. Tag strengths when correct work is present even on partial credit.',
      jsonObject: true,
      maxTokens: 2500,
    });

    const parsed = this.extractJsonObject(res.text) as {
      difficulty?: string;
      bloomLevel?: string;
      concepts?: Array<{ id: string; weight?: number }>;
      skills?: Array<{ id: string; weight?: number }>;
      misconceptions?: Array<{ id: string; weight?: number }>;
      misconceptionExact?: boolean;
      strengths?: Array<{ id: string; weight?: number }>;
      confidence?: number;
      unknown?: boolean;
      rationale?: string;
    };

    const conceptIds = new Set(input.pool.concepts.map((c) => c.conceptId));
    const skillIds = new Set(input.pool.skills.map((s) => s.skillId));
    const miscIds = new Set(input.pool.misconceptions.map((m) => m.misconceptionId));
    const strengthIds = new Set(input.pool.strengths.map((s) => s.strengthId));

    const concepts = (parsed.concepts ?? [])
      .filter((c) => conceptIds.has(c.id))
      .map((c) => ({ conceptId: c.id, weight: Number(c.weight ?? 0.5) }))
      .slice(0, 3);
    const skills = (parsed.skills ?? [])
      .filter((s) => skillIds.has(s.id))
      .map((s) => ({ skillId: s.id, weight: Number(s.weight ?? 0.5) }))
      .slice(0, 2);
    const rawMisconceptions = (parsed.misconceptions ?? [])
      .filter((m) => miscIds.has(m.id))
      .map((m) => ({ misconceptionId: m.id, weight: Number(m.weight ?? 0.5) }))
      .slice(0, 2);
    const strengths = (parsed.strengths ?? [])
      .filter((s) => strengthIds.has(s.id))
      .map((s) => ({ strengthId: s.id, weight: Number(s.weight ?? 0.5) }))
      .slice(0, 2);

    const reconciled = reconcileExactMisconceptions({
      misconceptions: rawMisconceptions,
      misconceptionExact: parsed.misconceptionExact,
      errorCodes: input.errorCodes,
      pool: input.pool,
      studentErred: this.studentErred(input),
    });

    const misconceptions = reconciled.misconceptions;

    const emptyBuckets =
      !concepts.length && !skills.length && !misconceptions.length;
    const unknown = parsed.unknown === true || (emptyBuckets && !reconciled.miscUnknown);

    if (unknown && fallback.concepts.length && !parsed.unknown) {
      // LLM empty but heuristic had concept/skill hits — merge, still exact-gate misc
      const fbMisc = reconcileExactMisconceptions({
        misconceptions: fallback.misconceptions,
        misconceptionExact: fallback.misconceptions.length > 0,
        errorCodes: input.errorCodes,
        pool: input.pool,
        studentErred: this.studentErred(input),
      });
      const merged = this.finalizeMiscUnknown(
        {
          ...fallback,
          difficulty: normalizeDifficulty(parsed.difficulty ?? fallback.difficulty),
          bloomLevel: normalizeBloom(parsed.bloomLevel ?? fallback.bloomLevel),
          misconceptions: fbMisc.misconceptions,
          confidence: Math.max(fallback.confidence, Number(parsed.confidence ?? 0)),
          reasonCode: 'LLM_EMPTY_FALLBACK_HEURISTIC',
          rationale: parsed.rationale ?? fallback.rationale,
          usedLlm: true,
          unknown: false,
        },
        fbMisc.miscUnknown,
        fbMisc.rejectedIds,
        fbMisc.reasonCode,
      );
      return merged;
    }

    const base: OntologyTagResult = {
      difficulty: normalizeDifficulty(parsed.difficulty),
      bloomLevel: normalizeBloom(parsed.bloomLevel),
      concepts,
      skills,
      misconceptions,
      strengths,
      confidence: Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.5))),
      reasonCode: unknown ? 'UNKNOWN_LLM' : 'LLM_CLOSED_SET',
      rationale: parsed.rationale ?? 'LLM closed-set tagging.',
      unknown,
      usedLlm: true,
    };

    return this.finalizeMiscUnknown(
      base,
      reconciled.miscUnknown,
      reconciled.rejectedIds,
      reconciled.reasonCode,
    );
  }
}
