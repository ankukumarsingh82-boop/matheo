import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConceptStepKind, Difficulty, NcertClass } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { Lang } from '../../common/i18n/current-lang.decorator';
import { UNIT_NAME_EN } from '../../common/i18n/content-en';
import { UNIT_NAME_HI } from '../../common/i18n/content-hi';
import { NCERT_CHAPTERS } from '../../common/curriculum/ncert-chapters';

/**
 * 수학식 답안 비교 — 학생 표기 변이를 흡수.
 *
 *   x^2     == x²    == x*x
 *   pi      == π
 *   sqrt(2) == √2
 *   1/2     == 0.5
 *   공백·콤마·중괄호·곱셈기호 무시
 *
 * 동치 클래스로 매핑한 두 문자열이 같으면 정답.
 */
function normalise(s: string): string {
  if (s == null) return '';
  let v = String(s).trim().toLowerCase();
  // 흔한 수학 기호 정규화
  v = v.replace(/π/g, 'pi');
  v = v.replace(/[√]/g, 'sqrt');
  v = v.replace(/[×*·•]/g, '');           // 곱셈 기호 제거
  v = v.replace(/\^/g, '');                // 지수 캐럿
  v = v.replace(/[²³⁴⁵⁶⁷⁸⁹]/g, (ch) =>
    String('²³⁴⁵⁶⁷⁸⁹'.indexOf(ch) + 2),  // 위첨자 숫자 → 일반 숫자
  );
  v = v.replace(/[°˚]/g, '');              // 도(°)
  v = v.replace(/\s+/g, '');               // 공백
  v = v.replace(/[,，{}()\[\]]/g, '');     // 콤마·괄호
  return v;
}

/** 분수 / 소수 동치 검사 — 가능하면 두 표기 모두 비교 */
function maybeFraction(s: string): number | null {
  // a/b 꼴
  const m = s.match(/^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/);
  if (m) {
    const b = Number(m[2]);
    if (b !== 0) return Number(m[1]) / b;
  }
  // 일반 숫자
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function answersMatch(accept: string, given: string): boolean {
  const a = normalise(accept);
  const g = normalise(given);
  if (a === g) return true;
  // 분수 ↔ 소수 동치
  const an = maybeFraction(a);
  const gn = maybeFraction(g);
  if (an !== null && gn !== null) {
    return Math.abs(an - gn) < 1e-9;
  }
  return false;
}

const CURRENT_CHAPTER_CODE_BY_SLOT = new Map<string, string>(
  NCERT_CHAPTERS.map((chapter) => [`${chapter.ncertClass}::${chapter.chapterNumber}`, chapter.chapterCode] as const),
);
const NCERT_MMD_SOURCE_PREFIX = 'NCERT MMD';

/**
 * 개념학습 (ConceptLesson) 서비스.
 *
 * 흐름:
 *   1. GET /concept-lessons              — 학년/단원 트리 (요약).
 *   2. GET /concept-lessons/:code        — 한 lesson 의 모든 step 상세.
 *   3. POST /concept-lessons/:code/start — ConceptProgress upsert (currentStep=1).
 *   4. POST /concept-lessons/:code/step  — 단계 완료 표시 (completedSteps push).
 *   5. POST /concept-lessons/:code/check — RETRIEVAL 응답 채점 → 통과 시 masteredAt.
 *   6. GET /concept-lessons/by-unit/:unitId — 단원의 lesson + mastered 여부 (gating).
 */
@Injectable()
export class ConceptLessonsService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- LIST ----------
  async tree(userId: string, lang: Lang, ncertClass?: NcertClass, subjectSlug?: string) {
    const lessons = await this.prisma.conceptLesson.findMany({
      where: {
        ...(ncertClass ? { ncertClass } : {}),
        ...(subjectSlug ? { subject: { slug: subjectSlug, isVisible: true } } : {}),
      },
      orderBy: [{ ncertClass: 'asc' }, { chapterNumber: 'asc' }],
      include: {
        unit: { select: { id: true, name: true } },
        progress: { where: { userId } },
        _count: { select: { steps: true } },
      },
    });
    return this.dedupeLessons(lessons).map((l) => this.shapeSummary(l, lang));
  }

  // ---------- DETAIL ----------
  async detail(userId: string, chapterCode: string, lang: Lang) {
    const resolvedCode = await this.resolveChapterCode(chapterCode);
    const lesson = await this.prisma.conceptLesson.findUnique({
      where: { chapterCode: resolvedCode },
      include: {
        steps: { orderBy: { stepIndex: 'asc' } },
        unit: { select: { id: true, name: true } },
        progress: { where: { userId } },
      },
    });
    if (!lesson) throw new NotFoundException(`ConceptLesson ${chapterCode} not found`);

    const progress = lesson.progress[0] ?? null;
    return {
      ...this.shapeSummary(lesson, lang),
      steps: lesson.steps.map((s) => {
        // lang 별 title/body 우선순위 (hi → hi → en → ko fallback)
        const sTitle =
          lang === 'hi' ? ((s as any).titleHi ?? s.titleEn) :
          lang === 'en' ? s.titleEn :
          s.titleKo;
        const sBody =
          lang === 'hi' ? ((s as any).bodyHi ?? s.bodyEn) :
          lang === 'en' ? s.bodyEn :
          s.bodyKo;
        // workedSteps · misconception JSON 에서 lang 에 맞는 필드만 추려서 노출 (다른 언어 누출 차단)
        const filteredWorkedSteps = Array.isArray(s.workedSteps)
          ? (s.workedSteps as any[]).map((w) => ({
              math: w.math,
              narration:
                lang === 'hi' ? (w.narrationHi ?? w.narrationEn) :
                lang === 'en' ? w.narrationEn :
                w.narrationKo,
            }))
          : null;
        const filteredMisc = s.misconception
          ? {
              wrong:
                lang === 'hi' ? ((s.misconception as any).wrongHi ?? (s.misconception as any).wrongEn) :
                lang === 'en' ? (s.misconception as any).wrongEn :
                (s.misconception as any).wrongKo,
              why:
                lang === 'hi' ? ((s.misconception as any).whyHi ?? (s.misconception as any).whyEn) :
                lang === 'en' ? (s.misconception as any).whyEn :
                (s.misconception as any).whyKo,
              correct:
                lang === 'hi' ? ((s.misconception as any).correctHi ?? (s.misconception as any).correctEn) :
                lang === 'en' ? (s.misconception as any).correctEn :
                (s.misconception as any).correctKo,
            }
          : null;
        return {
        id: s.id,
        stepIndex: s.stepIndex,
        kind: s.kind,
        title: sTitle,
        body: sBody,
        visualType: s.visualType,
        visualUrl: s.visualUrl,
        visualData: (s as any).visualData ?? null,
        misconception: filteredMisc,
        workedSteps: filteredWorkedSteps,
        // RETRIEVAL 응답 비교용 정답은 클라이언트에 노출하지 않는다 (check 엔드포인트에서만 비교).
        retrievalCheck: s.retrievalCheck
          ? this.publicRetrieval(s.retrievalCheck as any, lang)
          : null,
        reflectPrompts: s.reflectPrompts,
        };
      }),
      progress: progress
        ? {
            currentStep: progress.currentStep,
            completedSteps: progress.completedSteps,
            masteredAt: progress.masteredAt,
            retrievalScore: progress.retrievalScore,
          }
        : null,
    };
  }

  // ---------- START ----------
  async start(userId: string, chapterCode: string) {
    const resolvedCode = await this.resolveChapterCode(chapterCode);
    const lesson = await this.prisma.conceptLesson.findUnique({
      where: { chapterCode: resolvedCode },
      select: { id: true, prerequisiteCodes: true },
    });
    if (!lesson) throw new NotFoundException(`ConceptLesson ${chapterCode} not found`);

    // 선수 학습 chapterCode 의 ConceptProgress.masteredAt 이 있는지 확인.
    if (lesson.prerequisiteCodes.length > 0) {
      const prereqs = await this.prisma.conceptLesson.findMany({
        where: { chapterCode: { in: lesson.prerequisiteCodes } },
        select: { id: true, chapterCode: true },
      });
      const masteredIds = await this.prisma.conceptProgress.findMany({
        where: {
          userId,
          lessonId: { in: prereqs.map((p) => p.id) },
          masteredAt: { not: null },
        },
        select: { lessonId: true },
      });
      const masteredSet = new Set(masteredIds.map((m) => m.lessonId));
      const blockers = prereqs.filter((p) => !masteredSet.has(p.id));
      if (blockers.length > 0) {
        throw new BadRequestException({
          message: 'Prerequisites not met',
          missing: blockers.map((b) => b.chapterCode),
        });
      }
    }

    return this.prisma.conceptProgress.upsert({
      where: { userId_lessonId: { userId, lessonId: lesson.id } },
      update: {},
      create: { userId, lessonId: lesson.id, currentStep: 1 },
    });
  }

  // ---------- STEP COMPLETE ----------
  async completeStep(
    userId: string,
    chapterCode: string,
    stepIndex: number,
    durationSec = 0,
  ) {
    const resolvedCode = await this.resolveChapterCode(chapterCode);
    const lesson = await this.prisma.conceptLesson.findUnique({
      where: { chapterCode: resolvedCode },
      include: { steps: { select: { stepIndex: true } } },
    });
    if (!lesson) throw new NotFoundException();
    const total = lesson.steps.length;
    if (stepIndex < 1 || stepIndex > total) {
      throw new BadRequestException('stepIndex out of range');
    }

    const progress = await this.prisma.conceptProgress.upsert({
      where: { userId_lessonId: { userId, lessonId: lesson.id } },
      update: {},
      create: { userId, lessonId: lesson.id },
    });
    const completed = new Set(progress.completedSteps);
    completed.add(stepIndex);
    const next = Math.min(stepIndex + 1, total);

    return this.prisma.conceptProgress.update({
      where: { id: progress.id },
      data: {
        completedSteps: Array.from(completed).sort((a, b) => a - b),
        currentStep: next,
        durationSec: { increment: durationSec },
      },
    });
  }

  // ---------- RETRIEVAL CHECK ----------
  async checkRetrieval(
    userId: string,
    chapterCode: string,
    stepIndex: number,
    answer: string,
  ) {
    const resolvedCode = await this.resolveChapterCode(chapterCode);
    const lesson = await this.prisma.conceptLesson.findUnique({
      where: { chapterCode: resolvedCode },
      include: { steps: true },
    });
    if (!lesson) throw new NotFoundException();
    const step = lesson.steps.find((s) => s.stepIndex === stepIndex);
    if (!step || step.kind !== ConceptStepKind.RETRIEVAL) {
      throw new BadRequestException('Step is not a RETRIEVAL step');
    }

    const check = (step.retrievalCheck as any) ?? {};
    // 5지선다 객관식 우선 — choiceIndex 가 오면 그 정답성으로 채점.
    let passed = false;
    const choices: Array<{ choiceIndex: number; isCorrect: boolean }> = check.choices ?? [];
    const trimmed = (answer ?? '').trim();
    const idx = Number(trimmed);
    if (choices.length > 0 && Number.isInteger(idx) && idx >= 1 && idx <= choices.length) {
      const sel = choices.find((c) => c.choiceIndex === idx);
      passed = !!sel?.isCorrect;
    } else {
      // 텍스트 입력 (이전 모드) 호환 — accept 배열과 비교
      const accept: string[] = check.accept ?? [];
      passed = accept.some((a) => answersMatch(a, answer));
    }

    const progress = await this.prisma.conceptProgress.upsert({
      where: { userId_lessonId: { userId, lessonId: lesson.id } },
      update: {},
      create: { userId, lessonId: lesson.id },
    });

    // 점수: 정답이면 100, 아니면 기존 유지
    const newScore = passed ? 100 : progress.retrievalScore ?? 0;
    const updated = await this.prisma.conceptProgress.update({
      where: { id: progress.id },
      data: {
        retrievalScore: newScore,
        masteredAt: passed ? new Date() : progress.masteredAt,
        completedSteps: passed
          ? Array.from(new Set([...progress.completedSteps, stepIndex])).sort((a, b) => a - b)
          : progress.completedSteps,
      },
    });

    return {
      passed,
      score: updated.retrievalScore,
      explain: check.explain ?? null,
      hint: !passed ? check.hint ?? null : null,
    };
  }

  // ---------- PRACTICE PROBLEMS (chapter → 3-step MC problem list) ----------
  /**
   * 한 ConceptLesson 에 매핑된 Problem 목록 — 단원 학습 끝나면 3-step 객관식 풀이 대상.
   * Problem.conceptLessonId = lesson.id 로 시드/마이그레이션에서 채움.
   */
  async practiceProblems(chapterCode: string, _lang: Lang = 'en') {
    const resolvedCode = await this.resolveChapterCode(chapterCode);
    const lesson = await this.prisma.conceptLesson.findUnique({
      where: { chapterCode: resolvedCode },
      select: { id: true, ncertClass: true, chapterNumber: true },
    });
    if (!lesson) throw new NotFoundException();

    const select = {
      id: true, source: true, unitId: true, subUnitId: true,
      difficulty: true, difficultyLevel: true, body: true,
    } as const;
    const MIN_FALLBACK = 5; // 직접 매핑이 거의 없을 때만 same-class / global fallback 을 채운다.
    type PracticeProblemRow = {
      id: string;
      source: string;
      unitId: string;
      subUnitId: string | null;
      difficulty: Difficulty;
      difficultyLevel: number | null;
      body: string;
    };
    const out: PracticeProblemRow[] = [];
    const seenIds = new Set<string>();
    const seenBodies = new Set<string>();
    const normalizeBody = (value: string) => value.replace(/\s+/g, ' ').trim();
    const appendUnique = (items: PracticeProblemRow[], max = Number.MAX_SAFE_INTEGER) => {
      for (const p of items) {
        if (out.length >= max) break;
        const bodyKey = normalizeBody(p.body || p.source);
        if (!seenIds.has(p.id) && !seenBodies.has(bodyKey)) {
          out.push(p);
          seenIds.add(p.id);
          seenBodies.add(bodyKey);
        }
      }
    };

    // 1) Prefer directly mapped NCERT chapter problems from the extracted PDFs.
    const directNcert = await this.prisma.problem.findMany({
      where: {
        conceptLessonId: lesson.id,
        source: { startsWith: NCERT_MMD_SOURCE_PREFIX },
        steps: { some: { stepIndex: 1 } },
      },
      orderBy: { source: 'asc' },
      select,
    });
    appendUnique(directNcert);

    // Class 12 should show only its own NCERT/OCR chapter problems.
    // Do not leak older generic directly-mapped rows into mastery.
    if (lesson.ncertClass === 'CLASS_12') {
      if (out.length === 0) {
        const chapterSourcePrefix = `${NCERT_MMD_SOURCE_PREFIX} · ${lesson.ncertClass} · Ch${lesson.chapterNumber} `;
        const sameChapterBySource = await this.prisma.problem.findMany({
          where: {
            source: { startsWith: chapterSourcePrefix },
            steps: { some: { stepIndex: 1 } },
          },
          orderBy: { source: 'asc' },
          select,
        });
        appendUnique(sameChapterBySource);
      }
      return out;
    }

    // 2) Non-Class-12 fallback: if there are no NCERT chapter problems yet,
    // fall back to any directly mapped rows.
    if (directNcert.length === 0) {
      const directAny = await this.prisma.problem.findMany({
        where: { conceptLessonId: lesson.id, steps: { some: { stepIndex: 1 } } },
        orderBy: { source: 'asc' },
        select,
      });
      appendUnique(directAny);
    }

    const sameClassLessonIds = (await this.prisma.conceptLesson.findMany({
      where: { ncertClass: lesson.ncertClass, id: { not: lesson.id } },
      select: { id: true },
    })).map((l) => l.id);

    // 3) Then prefer same-class NCERT chapter problems before any older/generic content.
    if (out.length < MIN_FALLBACK && sameClassLessonIds.length > 0) {
      const sameClassNcert = await this.prisma.problem.findMany({
        where: {
          conceptLessonId: { in: sameClassLessonIds },
          source: { startsWith: NCERT_MMD_SOURCE_PREFIX },
          steps: { some: { stepIndex: 1 } },
        },
        orderBy: { source: 'asc' },
        select,
        take: MIN_FALLBACK * 4,
      });
      appendUnique(sameClassNcert, MIN_FALLBACK);
    }

    if (out.length < MIN_FALLBACK && sameClassLessonIds.length > 0) {
      const sameClassAny = await this.prisma.problem.findMany({
        where: {
          conceptLessonId: { in: sameClassLessonIds },
          steps: { some: { stepIndex: 1 } },
        },
        orderBy: { source: 'asc' },
        select,
        take: MIN_FALLBACK * 4,
      });
      appendUnique(sameClassAny, MIN_FALLBACK);
    }

    // 4) Last resort: any mapped NCERT problem, then any mapped problem.
    if (out.length < MIN_FALLBACK) {
      const anyMappedNcert = await this.prisma.problem.findMany({
        where: {
          conceptLessonId: { not: null },
          source: { startsWith: NCERT_MMD_SOURCE_PREFIX },
          steps: { some: { stepIndex: 1 } },
        },
        orderBy: { source: 'asc' },
        select,
        take: MIN_FALLBACK * 4,
      });
      appendUnique(anyMappedNcert, MIN_FALLBACK);
    }

    if (out.length < MIN_FALLBACK) {
      const anyMapped = await this.prisma.problem.findMany({
        where: { conceptLessonId: { not: null }, steps: { some: { stepIndex: 1 } } },
        orderBy: { source: 'asc' },
        select,
        take: MIN_FALLBACK * 4,
      });
      appendUnique(anyMapped, MIN_FALLBACK);
    }

    return out;
  }

  // ---------- UNIT GATING ----------
  /**
   * 한 Unit 의 모든 ConceptLesson 과 사용자 mastery 상태를 반환.
   * 프론트는 mastered 가 false 인 lesson 이 있으면 문제풀이 unlock 을 막는다.
   */
  async lessonsForUnit(userId: string, unitId: string, lang: Lang) {
    const lessons = await this.prisma.conceptLesson.findMany({
      where: { unitId },
      orderBy: [{ ncertClass: 'asc' }, { chapterNumber: 'asc' }],
      include: {
        progress: { where: { userId } },
        _count: { select: { steps: true } },
      },
    });
    return this.dedupeLessons(lessons).map((l) => this.shapeSummary(l, lang));
  }

  // ---------- helpers ----------
  private shapeSummary(l: any, lang: Lang) {
    const progress = (l.progress ?? [])[0] ?? null;
    // lang 별 우선순위: hi → hi 컬럼 (없으면 en fallback), en → en, ko → ko.
    const title =
      lang === 'hi' ? (l.titleHi ?? l.titleEn) :
      lang === 'en' ? l.titleEn :
      l.titleKo;
    const bigIdea =
      lang === 'hi' ? (l.bigIdeaHi ?? l.bigIdeaEn) :
      lang === 'en' ? l.bigIdeaEn :
      l.bigIdeaKo;
    return {
      id: l.id,
      chapterCode: l.chapterCode,
      ncertClass: l.ncertClass,
      chapterNumber: l.chapterNumber,
      title,
      bigIdea,
      estimatedMin: l.estimatedMin,
      cognitiveLoad: l.cognitiveLoad,
      prerequisiteCodes: l.prerequisiteCodes,
      // Unit.name 은 DB 상 한국어로 저장됨. lang 에 따라 EN/HI 변환.
      unit: l.unit
        ? {
            id: l.unit.id,
            name: lang === 'hi'
              ? (UNIT_NAME_HI[l.unit.name] ?? UNIT_NAME_EN[l.unit.name] ?? l.unit.name)
              : lang === 'en'
                ? (UNIT_NAME_EN[l.unit.name] ?? l.unit.name)
                : l.unit.name,
          }
        : null,
      mastered: !!progress?.masteredAt,
      currentStep: progress?.currentStep ?? null,
      retrievalScore: progress?.retrievalScore ?? null,
    };
  }

  private async resolveChapterCode(chapterCode: string): Promise<string> {
    const lesson = await this.prisma.conceptLesson.findUnique({
      where: { chapterCode },
      select: { chapterCode: true, ncertClass: true, chapterNumber: true },
    });
    if (!lesson) throw new NotFoundException(`ConceptLesson ${chapterCode} not found`);

    const candidates = await this.prisma.conceptLesson.findMany({
      where: {
        ncertClass: lesson.ncertClass,
        chapterNumber: lesson.chapterNumber,
      },
      select: {
        chapterCode: true,
        ncertClass: true,
        chapterNumber: true,
        updatedAt: true,
        _count: { select: { steps: true } },
      },
    });

    return this.pickPreferredLesson(candidates)?.chapterCode ?? lesson.chapterCode;
  }

  private dedupeLessons<T extends {
    chapterCode: string;
    ncertClass: string;
    chapterNumber: number;
    updatedAt?: Date | string | null;
    _count?: { steps: number };
  }>(lessons: T[]): T[] {
    const bySlot = new Map<string, T[]>();
    for (const lesson of lessons) {
      const key = this.lessonSlotKey(lesson.ncertClass, lesson.chapterNumber);
      if (!bySlot.has(key)) bySlot.set(key, []);
      bySlot.get(key)!.push(lesson);
    }

    return Array.from(bySlot.values())
      .map((group) => this.pickPreferredLesson(group))
      .filter((lesson): lesson is T => !!lesson)
      .sort((a, b) => {
        const classA = Number(String(a.ncertClass).replace('CLASS_', ''));
        const classB = Number(String(b.ncertClass).replace('CLASS_', ''));
        if (classA !== classB) return classA - classB;
        return a.chapterNumber - b.chapterNumber;
      });
  }

  private pickPreferredLesson<T extends {
    chapterCode: string;
    ncertClass: string;
    chapterNumber: number;
    updatedAt?: Date | string | null;
    _count?: { steps: number };
  }>(lessons: T[]): T | null {
    if (lessons.length === 0) return null;

    return [...lessons].sort((a, b) => {
      const preferredA = this.isPreferredChapterCode(a.ncertClass, a.chapterNumber, a.chapterCode) ? 1 : 0;
      const preferredB = this.isPreferredChapterCode(b.ncertClass, b.chapterNumber, b.chapterCode) ? 1 : 0;
      if (preferredA !== preferredB) return preferredB - preferredA;

      const stepsA = a._count?.steps ?? 0;
      const stepsB = b._count?.steps ?? 0;
      if (stepsA !== stepsB) return stepsB - stepsA;

      const updatedA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const updatedB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      if (updatedA !== updatedB) return updatedB - updatedA;

      return a.chapterCode.localeCompare(b.chapterCode);
    })[0] ?? null;
  }

  private lessonSlotKey(ncertClass: string, chapterNumber: number) {
    return `${ncertClass}::${chapterNumber}`;
  }

  private isPreferredChapterCode(ncertClass: string, chapterNumber: number, chapterCode: string) {
    return CURRENT_CHAPTER_CODE_BY_SLOT.get(this.lessonSlotKey(ncertClass, chapterNumber)) === chapterCode;
  }

  /** RETRIEVAL 응답에서 정답을 제거한 공개 안전한 페이로드. */
  // (helper: see answersMatch below)
  private publicRetrieval(check: any, lang: Lang) {
    const promptKo = check?.prompt?.ko ?? '';
    const promptEn = check?.prompt?.en ?? promptKo;
    const promptHi = check?.prompt?.hi ?? promptEn;
    const prompt = lang === 'hi' ? promptHi : lang === 'en' ? promptEn : promptKo;
    const hint = check?.hint
      ? lang === 'hi' ? (check.hint.hi ?? check.hint.en)
        : lang === 'en' ? check.hint.en
        : check.hint.ko
      : null;
    // 5지선다 보기 — isCorrect/rationale 은 비공개, text 만 lang 분기 노출.
    const choices = Array.isArray(check?.choices)
      ? check.choices.map((c: any) => ({
          choiceIndex: c.choiceIndex,
          text:
            lang === 'hi' ? (c.textHi ?? c.textEn ?? c.text ?? '') :
            lang === 'en' ? (c.textEn ?? c.text ?? '') :
            (c.textKo ?? c.text ?? ''),
        }))
      : [];
    return {
      prompt,
      hint,
      choices,
    };
  }
}
