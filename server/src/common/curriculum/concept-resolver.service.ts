import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../infrastructure/prisma/prisma.service";

type ResolverConcept = {
  id: string;
  code: string;
  name: string;
  unitId: string | null;
  gradeLevel: string | null;
  unit: { name: string; gradeLevels: string[] } | null;
};

type ResolverLesson = {
  id: string;
  chapterCode: string;
  unitId: string | null;
  subUnitId: string | null;
  ncertClass: string;
  titleEn: string;
  titleKo: string;
  bigIdeaEn: string;
};

export type ConceptResolutionInput = {
  userId?: string;
  classLevel?: number | null;
  chapterCode?: string | null;
  chapter?: string | null;
  topic?: string | null;
  concepts?: Array<string | null | undefined>;
  conceptCodes?: Array<string | null | undefined>;
  question?: string | null;
  answer?: unknown;
  explanation?: unknown;
  steps?: unknown;
  markingScheme?: unknown;
  stepwiseMarking?: unknown;
};

export type ResolvedConcept = {
  id: string;
  code: string;
  name: string;
  unitId: string | null;
};

export type ResolvedConceptLesson = {
  id: string;
  chapterCode: string;
  unitId: string | null;
  subUnitId: string | null;
  titleEn: string;
};

export type ConceptResolution = {
  concept: ResolvedConcept | null;
  concepts: ResolvedConcept[];
  lesson: ResolvedConceptLesson | null;
  unitId: string | null;
  subUnitId: string | null;
  conceptText: string | null;
  matched: boolean;
};

@Injectable()
export class ConceptResolverService {
  private readonly stopWords = new Set([
    "answer",
    "calculate",
    "class",
    "correct",
    "example",
    "find",
    "given",
    "marks",
    "math",
    "mathematics",
    "method",
    "ncert",
    "problem",
    "prove",
    "question",
    "show",
    "solve",
    "solution",
    "step",
    "student",
    "using",
    "value",
    "where",
    "which",
    "work",
  ]);

  constructor(private readonly prisma: PrismaService) {}

  async resolve(input: ConceptResolutionInput): Promise<ConceptResolution> {
    const classGrade = this.classLevelToGrade(input.classLevel);
    const chapterCode = input.chapterCode?.trim() || null;
    const exactCodes = this.unique(
      (input.conceptCodes ?? [])
        .filter((code): code is string => typeof code === "string")
        .map((code) => code.trim())
        .filter(Boolean),
    );

    const [userGrade, concepts, lessonByCode, lessons] = await Promise.all([
      classGrade ? Promise.resolve(null) : this.userGrade(input.userId),
      this.prisma.concept.findMany({
        select: {
          id: true,
          code: true,
          name: true,
          unitId: true,
          gradeLevel: true,
          unit: { select: { name: true, gradeLevels: true } },
        },
      }),
      chapterCode
        ? this.prisma.conceptLesson.findUnique({
            where: { chapterCode },
            select: {
              id: true,
              chapterCode: true,
              unitId: true,
              subUnitId: true,
              ncertClass: true,
              titleEn: true,
              titleKo: true,
              bigIdeaEn: true,
            },
          })
        : Promise.resolve(null),
      this.prisma.conceptLesson.findMany({
        select: {
          id: true,
          chapterCode: true,
          unitId: true,
          subUnitId: true,
          ncertClass: true,
          titleEn: true,
          titleKo: true,
          bigIdeaEn: true,
        },
      }),
    ]);
    const preferredGrade = classGrade ?? userGrade;
    const rankedConcepts = this.rankConcepts(
      concepts,
      exactCodes,
      input,
      preferredGrade,
    );
    const hasExactConceptMatch = rankedConcepts.some(
      (entry) => entry.exactIndex !== undefined,
    );
    const minConceptScore = this.minConceptScore(input, hasExactConceptMatch);
    const primaryEntry = rankedConcepts.find(
      (entry) => entry.score >= minConceptScore,
    );
    const primaryConcept = primaryEntry?.concept ?? null;
    const selectedConcepts = this.selectedConcepts(rankedConcepts, primaryEntry);
    const primaryUnitId =
      primaryConcept?.unitId ??
      selectedConcepts.find((concept) => concept.unitId)?.unitId ??
      null;

    const lesson = this.resolveLesson(
      lessonByCode,
      lessons,
      input,
      preferredGrade,
      primaryUnitId,
    );
    const unitId = primaryUnitId ?? lesson?.unitId ?? null;
    const subUnitId = lesson?.unitId === unitId ? lesson.subUnitId : null;
    const conceptText =
      primaryConcept?.name ?? this.firstText(input.concepts) ?? input.topic?.trim() ?? null;

    return {
      concept: primaryConcept ? this.publicConcept(primaryConcept) : null,
      concepts: selectedConcepts.map((concept) => this.publicConcept(concept)),
      lesson: lesson ? this.publicLesson(lesson) : null,
      unitId,
      subUnitId,
      conceptText,
      matched: Boolean(primaryConcept || lesson),
    };
  }

  private async userGrade(userId: string | undefined) {
    if (!userId) return null;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { gradeLevel: true },
    });
    return user?.gradeLevel ? String(user.gradeLevel) : null;
  }

  private rankConcepts(
    concepts: ResolverConcept[],
    exactCodes: string[],
    input: ConceptResolutionInput,
    preferredGrade: string | null,
  ) {
    const codeIndex = new Map(exactCodes.map((code, index) => [code, index]));
    const strongTexts = this.unique([
      ...this.texts(input.concepts),
      input.topic,
      ...this.labeledSignals(input.answer),
      ...this.labeledSignals(input.explanation),
      ...this.labeledSignals(input.steps),
      ...this.labeledSignals(input.markingScheme),
      ...this.labeledSignals(input.stepwiseMarking),
    ]);
    const mediumTexts = this.unique([input.chapter]);
    const weakTexts = this.unique([input.question]);

    return concepts
      .map((concept) => {
        const exactIndex = codeIndex.get(concept.code);
        let score = exactIndex === undefined ? 0 : 1000 - exactIndex;
        for (const text of strongTexts) {
          score += this.scoreTextAgainstConcept(text, concept, 40);
        }
        for (const text of mediumTexts) {
          score += this.scoreTextAgainstConcept(text, concept, 18);
        }
        for (const text of weakTexts) {
          score += this.scoreTextAgainstConcept(text, concept, 8);
        }
        if (score > 0 && preferredGrade) {
          score += this.gradeScore(concept, preferredGrade);
        }
        return { concept, score, exactIndex };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          (a.exactIndex ?? Number.MAX_SAFE_INTEGER) -
            (b.exactIndex ?? Number.MAX_SAFE_INTEGER) ||
          a.concept.name.localeCompare(b.concept.name),
      );
  }

  private minConceptScore(
    input: ConceptResolutionInput,
    hasExactConceptMatch: boolean,
  ): number {
    if (hasExactConceptMatch) return 100;
    if (input.topic?.trim() || this.firstText(input.concepts)) return 12;
    if (input.chapter?.trim()) return 10;
    return 8;
  }

  private selectedConcepts(
    rankedConcepts: Array<{
      concept: ResolverConcept;
      score: number;
      exactIndex?: number;
    }>,
    primaryEntry:
      | { concept: ResolverConcept; score: number; exactIndex?: number }
      | undefined,
  ) {
    const selected: ResolverConcept[] = [];
    for (const entry of rankedConcepts) {
      if (entry.exactIndex !== undefined) selected.push(entry.concept);
    }
    if (primaryEntry) selected.unshift(primaryEntry.concept);
    return this.uniqueBy(selected, (concept) => concept.id);
  }

  private resolveLesson(
    lessonByCode: ResolverLesson | null,
    lessons: ResolverLesson[],
    input: ConceptResolutionInput,
    preferredGrade: string | null,
    primaryUnitId: string | null,
  ) {
    if (lessonByCode && (!primaryUnitId || lessonByCode.unitId === primaryUnitId)) {
      return lessonByCode;
    }

    const candidates = primaryUnitId
      ? lessons.filter((lesson) => lesson.unitId === primaryUnitId)
      : lessons;
    const texts = this.unique([
      input.topic,
      ...this.texts(input.concepts),
      input.chapter,
      input.question,
    ]);
    if (texts.length === 0) return primaryUnitId ? null : lessonByCode;

    const ranked = candidates
      .map((lesson) => {
        let score = 0;
        for (const text of texts) score += this.scoreTextAgainstLesson(text, lesson);
        if (score > 0 && preferredGrade && lesson.ncertClass === preferredGrade) {
          score += 4;
        }
        return { lesson, score };
      })
      .sort((a, b) => b.score - a.score || a.lesson.titleEn.localeCompare(b.lesson.titleEn));
    const best = ranked[0];
    if (best && best.score >= (primaryUnitId ? 4 : 8)) return best.lesson;
    return primaryUnitId ? null : lessonByCode;
  }

  private scoreTextAgainstConcept(
    text: string | null | undefined,
    concept: ResolverConcept,
    weight: number,
  ) {
    const normalizedText = this.normalize(text);
    if (!normalizedText) return 0;
    const normalizedName = this.normalize(concept.name);
    const normalizedCode = this.normalize(concept.code);
    const normalizedUnit = this.normalize(concept.unit?.name);
    let score = 0;

    if (normalizedName && normalizedText === normalizedName) score += weight * 2;
    else if (
      normalizedName &&
      (normalizedText.includes(normalizedName) || normalizedName.includes(normalizedText))
    ) {
      score += weight * 1.5;
    }
    if (normalizedCode && normalizedText.includes(normalizedCode)) score += weight * 2;
    if (
      normalizedUnit &&
      (normalizedText === normalizedUnit ||
        normalizedText.includes(normalizedUnit) ||
        normalizedUnit.includes(normalizedText))
    ) {
      score += weight * 0.75;
    }

    const queryTokens = this.tokens(normalizedText);
    if (queryTokens.length === 0) return score;
    const conceptTokens = this.tokens(`${concept.name} ${concept.code}`);
    const unitTokens = this.tokens(concept.unit?.name ?? "");
    score += this.overlapScore(queryTokens, conceptTokens, weight);
    score += this.overlapScore(queryTokens, unitTokens, weight * 0.5);
    return score;
  }

  private scoreTextAgainstLesson(text: string | null | undefined, lesson: ResolverLesson) {
    const normalizedText = this.normalize(text);
    if (!normalizedText) return 0;
    const normalizedTitle = this.normalize(lesson.titleEn);
    let score = 0;
    if (normalizedText === normalizedTitle) score += 12;
    else if (
      normalizedTitle &&
      (normalizedText.includes(normalizedTitle) || normalizedTitle.includes(normalizedText))
    ) {
      score += 10;
    }
    const queryTokens = this.tokens(normalizedText);
    const lessonTokens = this.tokens(
      [lesson.titleEn, lesson.titleKo, lesson.bigIdeaEn, lesson.chapterCode].join(" "),
    );
    return score + this.overlapScore(queryTokens, lessonTokens, 10);
  }

  private overlapScore(queryTokens: string[], targetTokens: string[], weight: number) {
    if (queryTokens.length === 0 || targetTokens.length === 0) return 0;
    const targetSet = new Set(targetTokens);
    const overlap = queryTokens.filter((token) => targetSet.has(token)).length;
    return overlap * (weight / Math.max(2, queryTokens.length));
  }

  private gradeScore(concept: ResolverConcept, preferredGrade: string) {
    if (concept.gradeLevel === preferredGrade) return 6;
    if (concept.unit?.gradeLevels.includes(preferredGrade)) return 4;
    if (concept.gradeLevel) return -2;
    return 0;
  }

  private labeledSignals(value: unknown) {
    const signals: string[] = [];
    for (const text of this.flattenStrings(value)) {
      for (const segment of text.split(/[\n\r]+/)) {
        if (!/\b(core\s+concept|concept|topic|chapter)\b/i.test(segment)) continue;
        signals.push(segment);
        const stripped = segment.replace(
          /^.*?\b(core\s+concept|concept|topic|chapter)\b\s*[:-]?\s*/i,
          "",
        );
        if (stripped !== segment) signals.push(stripped);
      }
    }
    return this.unique(signals);
  }

  private flattenStrings(value: unknown, depth = 0): string[] {
    if (depth > 4 || value == null) return [];
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) {
      return value.flatMap((item) => this.flattenStrings(item, depth + 1));
    }
    if (typeof value === "object") {
      return Object.values(value as Record<string, unknown>).flatMap((item) =>
        this.flattenStrings(item, depth + 1),
      );
    }
    return [];
  }

  private tokens(value: string) {
    const rawTokens = this.normalize(value)
      .split(/\s+/)
      .filter((token) => token.length >= 3 && !this.stopWords.has(token));
    return this.unique(rawTokens.flatMap((token) => this.tokenVariants(token)));
  }

  private tokenVariants(token: string) {
    const variants = [token];
    if (token.endsWith("ices") && token.length > 5) {
      variants.push(`${token.slice(0, -4)}ix`, `${token.slice(0, -4)}ex`);
    } else if (token.endsWith("ies") && token.length > 4) {
      variants.push(`${token.slice(0, -3)}y`);
    } else if (token.endsWith("s") && token.length > 4) {
      variants.push(token.slice(0, -1));
    }
    return variants;
  }

  private normalize(value: string | null | undefined) {
    return (value ?? "").toLowerCase().replace(/[^a-z0-9가-힣]+/g, " ").trim();
  }

  private unique<T>(values: Array<T | null | undefined>) {
    return Array.from(
      new Set(
        values.filter((value): value is T => {
          if (typeof value === "string") return value.trim().length > 0;
          return value !== null && value !== undefined;
        }),
      ),
    );
  }

  private uniqueBy<T>(values: T[], key: (value: T) => string) {
    const seen = new Set<string>();
    return values.filter((value) => {
      const id = key(value);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }

  private firstText(values: Array<string | null | undefined> | undefined) {
    return values?.find((value) => value?.trim())?.trim() ?? null;
  }

  private texts(values: Array<string | null | undefined> | undefined) {
    return this.unique(
      (values ?? [])
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim()),
    );
  }

  private classLevelToGrade(classLevel: number | null | undefined) {
    const numeric = Number(classLevel);
    if (!Number.isInteger(numeric) || numeric < 7 || numeric > 12) return null;
    return `CLASS_${numeric}`;
  }

  private publicConcept(concept: ResolverConcept): ResolvedConcept {
    return {
      id: concept.id,
      code: concept.code,
      name: concept.name,
      unitId: concept.unitId,
    };
  }

  private publicLesson(lesson: ResolverLesson): ResolvedConceptLesson {
    return {
      id: lesson.id,
      chapterCode: lesson.chapterCode,
      unitId: lesson.unitId,
      subUnitId: lesson.subUnitId,
      titleEn: lesson.titleEn,
    };
  }
}
