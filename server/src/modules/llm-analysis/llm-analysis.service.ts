import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { ConfigService } from '@nestjs/config';
import {
  ErrorCode,
  ErrorType,
  LLMValidationStatus,
  MasteryUpdateSource,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AiService } from '../../infrastructure/ai/ai.service';
import { RedisService } from '../../infrastructure/redis/redis.service';
import {
  AttemptAnalysis,
  AttemptAnalysisInput,
  AttemptAnalysisSchema,
  PROMPT_VERSION,
  buildAttemptAnalysisPrompt,
} from '../../infrastructure/ai/prompts/attempt-analyze.prompt';
import {
  errorTypeFromErrorCodes,
  normalizeErrorCodes,
} from '../../common/utils/error-classification.util';
import { MasteryTrajectoryService } from '../mastery/mastery-trajectory.service';
import { ErrorPatternService } from '../mastery/error-pattern.service';

type AnalysisRawOutput = {
  raw?: string;
  parseError: string | null;
  cacheHit?: boolean;
  cacheSource?: 'redis' | 'db';
  reusedFromLogId?: string | null;
};

/**
 * LLMAnalysisService — 명세서 Flow 3 (LLM 분석) 의 핵심 구현.
 *
 *   1. Attempt + Problem + Concept 정보 수집
 *   2. buildAttemptAnalysisPrompt 로 prompt 생성
 *   3. inputHash 계산 (canonical JSON SHA-256)
 *   4. AiService.generateText 호출 (Redis 캐시 + retry + circuit breaker)
 *   5. rawOutput parse → AttemptAnalysisSchema 검증
 *   6. LLMAnalysisLog 저장 (rawOutput / parsedOutput / validationStatus)
 *   7. validationStatus = VALIDATED 인 경우에만:
 *        - Attempt.errorCodes 를 LLM 결과로 덮어쓰기
 *        - ErrorPatternProfile / MasteryTrajectory 를 LLM 결과로 재계산
 *      (updatedBy = LLM 또는 HYBRID)
 *
 *   주의:
 *     - rawOutput 을 그대로 비즈니스 로직에 쓰지 않음.
 *     - confidenceScore < 0.5 → NEEDS_REVIEW (인간 검수 대기).
 *     - JSON parse 실패 / schema mismatch → REJECTED (반영 없음).
 *     - 모든 호출은 LLMAnalysisLog 1 row 생성 — 누락 X.
 *     - promptVersion + inputHash 저장으로 회귀 분석 가능.
 *
 *   호출 시점: LlmAnalysisListener (attempt.completed 이벤트, 비동기).
 */
@Injectable()
export class LLMAnalysisService {
  private readonly logger = new Logger(LLMAnalysisService.name);
  private static readonly RESULT_CACHE_TTL_SEC = 7 * 24 * 60 * 60;
  /**
   * 명세서 §3-4 권장 임계값:
   *   confidenceScore >= 0.75 → 자동 반영 (VALIDATED)
   *   0.5 <= score < 0.75    → NEEDS_REVIEW
   *   score < 0.5             → REJECTED
   */
  private static readonly AUTO_APPLY = 0.75;
  private static readonly NEEDS_REVIEW = 0.5;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
    private readonly trajectory: MasteryTrajectoryService,
    private readonly errorPattern: ErrorPatternService,
  ) {}

  /**
   * 한 attempt 를 분석. 처음부터 끝까지 — prompt → LLM → 검증 → 저장 → 반영.
   * 실패해도 throw 하지 않고 LLMAnalysisLog 만 남기고 끝낸다 (학생 흐름 차단 X).
   */
  async analyzeAttempt(attemptId: string): Promise<void> {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        problem: {
          include: {
            concepts: { include: { concept: { select: { id: true, code: true } } } },
          },
        },
      },
    });
    if (!attempt) {
      this.logger.warn(`analyzeAttempt: attempt ${attemptId} not found`);
      return;
    }

    const input: AttemptAnalysisInput = {
      problemBody: attempt.problem.body,
      problemAnswer: attempt.problem.answer,
      problemExplanation: attempt.problem.concept,
      expectedSolutionSteps: attempt.problem.expectedSolutionSteps as unknown,
      commonErrorCodes: attempt.problem.commonErrorCodes,
      studentAnswer: attempt.answer,
      isCorrect: attempt.isCorrect,
      stepByStepInput: attempt.stepByStepInput as unknown,
      responseTimeSec: attempt.durationSec,
      selfConfidenceScore: attempt.selfConfidenceScore,
      hintUsed: attempt.hintUsed,
      hintCount: attempt.hintCount,
      conceptTags: attempt.problem.concepts.map((pc) => pc.concept.code),
      lang: 'ko', // i18n 확장 시 user.locale 로 전환
    };
    const prompt = buildAttemptAnalysisPrompt(input);
    const inputHash = this.hashInput(input);
    const modelName = this.config.get<string>('ai.llm.model') ?? 'gpt-5.4-mini';

    let rawOutput: AnalysisRawOutput;
    let parsed: AttemptAnalysis | null = null;
    let validationStatus: LLMValidationStatus = LLMValidationStatus.PENDING;
    let confidenceScore = 0;
    let parseErrorMessage: string | null = null;

    const reused = await this.lookupReusableAnalysis(inputHash);
    if (reused) {
      parsed = reused.parsed;
      validationStatus = reused.validationStatus;
      confidenceScore = reused.confidenceScore;
      rawOutput = {
        cacheHit: true,
        cacheSource: reused.source,
        reusedFromLogId: reused.reusedFromLogId,
        parseError: null,
      };
    } else {
      try {
        const res = await this.ai.generateText(
          {
            prompt,
            system:
              'You are a math learning diagnostician. Output strictly the JSON requested. No prose, no code fences. When any output string contains math notation, formulas, answers, or units attached to quantities, use LaTeX with \\( ... \\) inline and \\[ ... \\] display delimiters. Do not use raw $...$ delimiters.',
            maxTokens: 800,
            temperature: 0.2,
          },
          { userId: attempt.userId },
        );
        const raw = res.text;
        rawOutput = { raw, parseError: null };

        // JSON 파싱 — 코드펜스/주변 텍스트 제거 후 파싱.
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        const jsonStr = jsonMatch ? jsonMatch[0] : raw;
        const parsedJson = JSON.parse(jsonStr);
        const validated = AttemptAnalysisSchema.safeParse(parsedJson);
        if (!validated.success) {
          validationStatus = LLMValidationStatus.REJECTED;
          parseErrorMessage = validated.error.message.slice(0, 500);
          rawOutput.parseError = parseErrorMessage;
        } else {
          parsed = validated.data;
          confidenceScore = parsed.confidenceScore;

          // 명세서 §3-4 검증 1: errorCodes 가 Problem.commonErrorCodes 또는 enum 안에 있는지.
          const allowedCodes = new Set([
            ...attempt.problem.commonErrorCodes,
            ErrorCode.SIGN,
            ErrorCode.ALG,
            ErrorCode.CON,
            ErrorCode.FORMULA,
            ErrorCode.GRAPH,
            ErrorCode.UNIT,
            ErrorCode.CALC,
            ErrorCode.LOGIC,
            ErrorCode.TIME,
            ErrorCode.OTHER,
          ]);
          const allErrorsAllowed = parsed.errorCodes.every((c) => allowedCodes.has(c));

          // 명세서 §3-4 검증 2: conceptWeakness 가 Problem.concepts (의 code) 와 매칭되는지.
          // Phase 1 단순화: 최소 1 개라도 매칭되면 OK. 매칭 안 되면 약한 신호 → NEEDS_REVIEW.
          const conceptCodes = new Set(attempt.problem.concepts.map((pc) => pc.concept.code));
          const conceptOverlap =
            parsed.conceptWeakness.length === 0
              ? true // LLM 이 weakness 보고 X 면 통과
              : parsed.conceptWeakness.some((w) => conceptCodes.has(w));

          // 명세서 §3-4 임계값:
          //   confidence >= 0.75 AND 검증 통과 → VALIDATED (자동 반영)
          //   0.5 ~ 0.75 또는 conceptWeakness 매칭 X → NEEDS_REVIEW
          //   confidence < 0.5 또는 errorCodes 범위 밖 → REJECTED
          if (!allErrorsAllowed) {
            validationStatus = LLMValidationStatus.REJECTED;
            parseErrorMessage = `LLM errorCodes outside allowed set: ${parsed.errorCodes.join(',')}`;
            rawOutput.parseError = parseErrorMessage;
          } else if (confidenceScore < LLMAnalysisService.NEEDS_REVIEW) {
            validationStatus = LLMValidationStatus.REJECTED;
          } else if (confidenceScore < LLMAnalysisService.AUTO_APPLY || !conceptOverlap) {
            validationStatus = LLMValidationStatus.NEEDS_REVIEW;
          } else {
            validationStatus = LLMValidationStatus.VALIDATED;
          }
        }
      } catch (err) {
        rawOutput = {
          raw: JSON.stringify({ error: (err as Error).message }),
          parseError: null,
        };
        validationStatus = LLMValidationStatus.REJECTED;
        parseErrorMessage = (err as Error).message;
        rawOutput.parseError = parseErrorMessage;
        this.logger.warn(`LLM analyzeAttempt error for ${attemptId}: ${parseErrorMessage}`);
      }
    }

    // LLMAnalysisLog 무조건 1 row 저장.
    const log = await this.prisma.lLMAnalysisLog.create({
      data: {
        userId: attempt.userId,
        attemptId: attempt.id,
        problemId: attempt.problemId,
        tenantId: attempt.tenantId,
        modelName,
        promptVersion: PROMPT_VERSION,
        inputHash,
        rawOutput: rawOutput as Prisma.InputJsonObject,
        parsedOutput: (parsed as unknown as object) ?? { rejected: true },
        confidenceScore,
        validationStatus,
      },
    });
    await this.storeReusableAnalysis(inputHash, log.id, parsed, validationStatus, confidenceScore);

    // VALIDATED 인 경우에만 비즈니스 로직 반영.
    if (validationStatus !== LLMValidationStatus.VALIDATED || !parsed) {
      this.logger.log(
        `Attempt ${attemptId} LLM analysis status=${validationStatus} — no DB mutation`,
      );
      return;
    }
    const finalErrorCodes = normalizeErrorCodes(
      parsed.errorCodes,
      attempt.isCorrect ? null : ErrorType.OTHER,
    );
    const finalErrorType = errorTypeFromErrorCodes(finalErrorCodes, ErrorType.OTHER);

    // 1) Attempt.errorCodes 를 LLM 결과로 덮어쓰기 (rule-based 1차 추정 → LLM 검증된 값).
    await this.prisma.attempt.update({
      where: { id: attempt.id },
      data: { errorCodes: finalErrorCodes },
    });

    // 2) ErrorPatternProfile 갱신 — LLM errorCodes 로 재계산.
    const conceptIds = attempt.problem.concepts.map((pc) => pc.conceptId);
    const trajectories = await this.prisma.masteryTrajectory.findMany({
      where: { userId: attempt.userId, conceptId: { in: conceptIds } },
      select: { conceptId: true, masteryScore: true },
    });
    const masteryByConcept = new Map(trajectories.map((t) => [t.conceptId, t.masteryScore]));
    await this.errorPattern.updateAfterAttempt({
      userId: attempt.userId,
      tenantId: attempt.tenantId,
      attemptId: attempt.id,
      conceptIds,
      errorCodes: finalErrorCodes,
      isCorrect: attempt.isCorrect,
      masteryScoreByConcept: masteryByConcept,
    });

    // 3) MasteryTrajectory 재계산 — updatedBy=LLM 으로 source 변경.
    //    delta 는 1차 RULE_BASED 가 이미 반영했으므로 여기서는 source/trend 갱신만.
    for (const cid of conceptIds) {
      const t = await this.prisma.masteryTrajectory.findUnique({
        where: { userId_conceptId: { userId: attempt.userId, conceptId: cid } },
      });
      if (t) {
        await this.prisma.masteryTrajectory.update({
          where: { id: t.id },
          data: { updatedBy: MasteryUpdateSource.HYBRID },
        });
      }
    }

    // 4) WrongNote.insight 갱신 (LLM reasoningSummary 로).
    await this.prisma.wrongNote.updateMany({
      where: { userId: attempt.userId, problemId: attempt.problemId },
      data: {
        errorType: finalErrorType,
        errorCodes: finalErrorCodes,
        insight: parsed.reasoningSummary,
        status: 'ANALYZING',
      },
    });

    this.logger.log(
      `Attempt ${attemptId} LLM analysis VALIDATED — errorCodes=${finalErrorCodes.join(',')} conf=${confidenceScore.toFixed(2)}`,
    );
  }

  /** Canonical JSON SHA-256 — 같은 입력 반복 호출 시 inputHash 일치. */
  private hashInput(input: AttemptAnalysisInput): string {
    const canonical = JSON.stringify(this.canonicalize(input));
    return createHash('sha256').update(canonical).digest('hex');
  }

  private canonicalize(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => this.canonicalize(item));
    }
    if (value && typeof value === 'object') {
      return Object.keys(value as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          acc[key] = this.canonicalize((value as Record<string, unknown>)[key]);
          return acc;
        }, {});
    }
    return value;
  }

  private async lookupReusableAnalysis(inputHash: string): Promise<{
    parsed: AttemptAnalysis;
    validationStatus:
      | typeof LLMValidationStatus.VALIDATED
      | typeof LLMValidationStatus.NEEDS_REVIEW;
    confidenceScore: number;
    reusedFromLogId: string | null;
    source: 'redis' | 'db';
  } | null> {
    const cacheKey = this.cacheKey(inputHash);
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      try {
        const parsedCache = JSON.parse(cached) as {
          parsed: unknown;
          validationStatus: LLMValidationStatus;
          confidenceScore: number;
          reusedFromLogId: string | null;
        };
        const validated = this.toReusableAnalysis(
          parsedCache.parsed,
          parsedCache.validationStatus,
          parsedCache.confidenceScore,
        );
        if (validated) {
          return {
            ...validated,
            reusedFromLogId: parsedCache.reusedFromLogId ?? null,
            source: 'redis',
          };
        }
      } catch (err) {
        this.logger.warn(`LLM reusable cache parse failed for ${inputHash}: ${(err as Error).message}`);
      }
    }

    const since = new Date(Date.now() - LLMAnalysisService.RESULT_CACHE_TTL_SEC * 1000);
    const existing = await this.prisma.lLMAnalysisLog.findFirst({
      where: {
        promptVersion: PROMPT_VERSION,
        inputHash,
        validationStatus: { in: [LLMValidationStatus.VALIDATED, LLMValidationStatus.NEEDS_REVIEW] },
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        parsedOutput: true,
        validationStatus: true,
        confidenceScore: true,
      },
    });
    if (!existing) {
      return null;
    }

    const reusable = this.toReusableAnalysis(
      existing.parsedOutput,
      existing.validationStatus,
      existing.confidenceScore,
    );
    if (!reusable) {
      return null;
    }

    await this.redis.set(
      cacheKey,
      JSON.stringify({
        parsed: reusable.parsed,
        validationStatus: reusable.validationStatus,
        confidenceScore: reusable.confidenceScore,
        reusedFromLogId: existing.id,
      }),
      LLMAnalysisService.RESULT_CACHE_TTL_SEC,
    );

    return {
      ...reusable,
      reusedFromLogId: existing.id,
      source: 'db',
    };
  }

  private async storeReusableAnalysis(
    inputHash: string,
    logId: string,
    parsed: AttemptAnalysis | null,
    validationStatus: LLMValidationStatus,
    confidenceScore: number,
  ) {
    if (!parsed) {
      return;
    }
    if (
      validationStatus !== LLMValidationStatus.VALIDATED &&
      validationStatus !== LLMValidationStatus.NEEDS_REVIEW
    ) {
      return;
    }

    await this.redis.set(
      this.cacheKey(inputHash),
      JSON.stringify({
        parsed,
        validationStatus,
        confidenceScore,
        reusedFromLogId: logId,
      }),
      LLMAnalysisService.RESULT_CACHE_TTL_SEC,
    );
  }

  private toReusableAnalysis(
    parsedOutput: unknown,
    validationStatus: LLMValidationStatus,
    confidenceScore: number,
  ): {
    parsed: AttemptAnalysis;
    validationStatus:
      | typeof LLMValidationStatus.VALIDATED
      | typeof LLMValidationStatus.NEEDS_REVIEW;
    confidenceScore: number;
  } | null {
    if (
      validationStatus !== LLMValidationStatus.VALIDATED &&
      validationStatus !== LLMValidationStatus.NEEDS_REVIEW
    ) {
      return null;
    }

    const validated = AttemptAnalysisSchema.safeParse(parsedOutput);
    if (!validated.success) {
      return null;
    }

    return {
      parsed: validated.data,
      validationStatus,
      confidenceScore,
    };
  }

  private cacheKey(inputHash: string) {
    return `llm-analysis:attempt:${PROMPT_VERSION}:${inputHash}`;
  }
}
