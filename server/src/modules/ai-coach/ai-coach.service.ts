import { Injectable } from '@nestjs/common';
import { ErrorCode, ErrorType } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ERROR_TYPE_LABEL_KO } from '../../common/enums/error-type.enum';
import {
  errorTypeFromErrorCodes,
  normalizeErrorCodes,
} from '../../common/utils/error-classification.util';
import { Lang } from '../../common/i18n/current-lang.decorator';
import {
  AI_COACH_EN,
  ERROR_TYPE_EN,
  UNIT_NAME_EN,
  SUB_UNIT_NAME_EN,
} from '../../common/i18n/content-en';
import {
  AI_COACH_HI,
  ERROR_TYPE_HI,
  UNIT_NAME_HI,
  SUB_UNIT_NAME_HI,
} from '../../common/i18n/content-hi';

/** lang 에 맞는 AI_COACH dict (HI 가 우선, 없으면 EN). */
function pickCoach(lang: Lang) {
  return lang === 'hi' ? AI_COACH_HI : AI_COACH_EN;
}
function pickUnit(name: string, lang: Lang): string {
  if (lang === 'hi') return UNIT_NAME_HI[name] ?? UNIT_NAME_EN[name] ?? name;
  if (lang !== 'ko') return UNIT_NAME_EN[name] ?? name;
  return name;
}
function pickSubUnit(name: string, lang: Lang): string {
  if (lang === 'hi') return SUB_UNIT_NAME_HI[name] ?? SUB_UNIT_NAME_EN[name] ?? name;
  if (lang !== 'ko') return SUB_UNIT_NAME_EN[name] ?? name;
  return name;
}
function pickErrorType(key: string, lang: Lang): string {
  if (lang === 'hi')
    return ERROR_TYPE_HI[key] ?? ERROR_TYPE_EN[key as keyof typeof ERROR_TYPE_EN] ?? key;
  if (lang !== 'ko') return ERROR_TYPE_EN[key as keyof typeof ERROR_TYPE_EN] ?? key;
  return key;
}

/**
 * AI 코치 — 사용자 데이터 기반 결정론적 텍스트 생성. KO/EN 분기.
 */
@Injectable()
export class AiCoachService {
  constructor(private readonly prisma: PrismaService) {}

  async diagnosis(userId: string, lang: Lang = 'ko') {
    const weakest = await this.prisma.masterySnapshot.findFirst({
      where: { userId },
      orderBy: { score: 'asc' },
      include: { unit: true },
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayAct = await this.prisma.dailyActivity.findUnique({
      where: { userId_date: { userId, date: today } },
    });
    const remainingMin = Math.max(0, 180 - (todayAct?.durationMin ?? 0));

    const weakScore = Math.round(weakest?.score ?? 0);
    const recoverable = Math.min(12, Math.max(2, Math.round((100 - weakScore) / 6)));
    const weakUnitDisplay = weakest ? pickUnit(weakest.unit.name, lang) : null;
    const coach = pickCoach(lang);

    let headline: string;
    if (lang === 'ko') {
      if (!weakest) headline = `학습 데이터를 모으는 중이에요. 첫 학습 세션을 시작해보세요`;
      else if (remainingMin === 0)
        headline = `오늘 목표를 달성했어요. ${weakest.unit.name} 약점 보강으로 +${recoverable}점 추가 가능`;
      else
        headline = `오늘 ${remainingMin}분만 더 투자하면 ${weakest.unit.name}에서 ${recoverable}점을 회복할 수 있어요`;
    } else {
      if (!weakest) headline = coach.diagnosis.headlineNoData;
      else if (remainingMin === 0)
        headline = coach.diagnosis.headlineGoalDone(weakUnitDisplay!, recoverable);
      else headline = coach.diagnosis.headlineActive(remainingMin, weakUnitDisplay!, recoverable);
    }

    return {
      headline,
      weakUnit: weakUnitDisplay,
      // 데이터 없으면 가짜 0 점 대신 null
      weakScore: weakest ? weakScore : null,
      // 가짜 'v2.4.1' 버전 표기 제거
      version: null as string | null,
      // 데이터 없으면 '방금' 같은 가짜 시간 표시 안 함 — null 로
      updatedAgo: weakest ? this.formatAgo(weakest.updatedAt, lang) : null,
    };
  }

  async errorDna(userId: string, lang: Lang = 'ko') {
    const since = new Date();
    since.setDate(since.getDate() - 30);
    const rows = await this.prisma.wrongNote.findMany({
      where: { userId, createdAt: { gte: since } },
      select: { errorType: true, errorCodes: true },
    });
    const buckets = rows.reduce<Record<string, number>>((acc, row) => {
      const errorType = errorTypeFromErrorCodes(
        normalizeErrorCodes(row.errorCodes as ErrorCode[] | undefined, row.errorType as ErrorType),
        row.errorType as ErrorType,
      );
      acc[errorType] = (acc[errorType] ?? 0) + 1;
      return acc;
    }, {});
    const totalRaw = rows.length;

    // 표본 부족 — 빈 distribution 반환 (가짜 0% 막대 4개 안 보임)
    if (totalRaw < 3) {
      return {
        distribution: [],
        insight: this.buildErrorDnaInsight({ key: 'OTHER', name: '', value: 0 }, totalRaw, lang),
      };
    }

    const COLORS: Record<string, string> = {
      CONCEPT_MISUNDERSTANDING: '#8B3A1F',
      CALCULATION_MISTAKE: '#B5552B',
      TIME_SHORTAGE: '#C97B4A',
      OTHER: '#A89684',
    };
    const distribution = (
      ['CONCEPT_MISUNDERSTANDING', 'CALCULATION_MISTAKE', 'TIME_SHORTAGE', 'OTHER'] as const
    )
      .map((k) => {
        return {
          key: k,
          name:
            lang === 'ko'
              ? ERROR_TYPE_LABEL_KO[k as keyof typeof ERROR_TYPE_LABEL_KO]
              : pickErrorType(k, lang),
          value: Math.round(((buckets[k] ?? 0) / totalRaw) * 100),
          color: COLORS[k],
        };
      })
      .filter((d) => d.value > 0); // 0% 카테고리는 표시 안 함

    const top = [...distribution].sort((a, b) => b.value - a.value)[0];
    return {
      distribution,
      insight: this.buildErrorDnaInsight(top, totalRaw, lang),
    };
  }

  private buildErrorDnaInsight(
    top: { key: string; name: string; value: number },
    total: number,
    lang: Lang,
  ): string {
    if (lang !== 'ko') {
      if (total < 3) return AI_COACH_EN.errorDna.insufficient;
      const r =
        AI_COACH_EN.errorDna.advice[top.key as keyof typeof AI_COACH_EN.errorDna.advice] ??
        AI_COACH_EN.errorDna.advice.OTHER;
      return AI_COACH_EN.errorDna.insightTpl(top.name, top.value, r.advice, r.expected);
    }
    if (total < 3)
      return '아직 분석할 오답 데이터가 부족합니다. 5문제 이상 풀고 다시 확인해주세요.';
    // 처방 메시지 — 가짜 효과 수치 ("2주 안에 +12%") 제거. 일반 권고만 제공.
    const RX: Record<string, { advice: string; expected: string }> = {
      CONCEPT_MISUNDERSTANDING: {
        advice:
          '개념 재구조화 — 정의·정리를 직접 종이에 다시 쓰고, 비슷한 유형 5문제를 풀어 적용 영역을 확장',
        expected: '재구조화 후 비슷한 유형 다시 풀이로 정착도 확인',
      },
      CALCULATION_MISTAKE: {
        advice:
          '단계별 풀이 검증 — 풀이 중간에 부호/지수/대입을 한 번씩 체크하는 습관 + 시간 압박 없는 환경에서 정확도 훈련',
        expected: '검산 습관으로 단계별 오답 감소',
      },
      TIME_SHORTAGE: {
        advice:
          '표준 풀이 패턴 암기 + 실전 타이머 훈련 — standard approach를 5개 정착시킨 후 기출 응용',
        expected: '표준 풀이 정착 후 응용 단계로 전환',
      },
      OTHER: {
        advice: '오답 5건 이상 누적 시 카테고리 분석 권장',
        expected: '체크리스트 기반 디버깅',
      },
    };
    const r = RX[top.key] ?? RX.OTHER;
    return `${top.name}가 ${top.value}%로 가장 높아요. 추천 처방: ${r.advice}. 예상 효과: ${r.expected}.`;
  }

  async patterns(userId: string, lang: Lang = 'ko') {
    const since = new Date();
    since.setDate(since.getDate() - 30);

    const wrongChoiceAttempts = await this.prisma.attempt.findMany({
      where: { userId, isCorrect: false, choiceId: { not: null }, createdAt: { gte: since } },
      include: {
        choice: { include: { step: true } },
        problem: { include: { unit: true, subUnit: true } },
      },
    });

    if (wrongChoiceAttempts.length >= 3) {
      type DBucket = {
        count: number;
        distractorType: string;
        stepType: string;
        unitName: string;
        subUnitNames: Set<string>;
      };
      const dBuckets = new Map<string, DBucket>();
      for (const a of wrongChoiceAttempts) {
        if (!a.choice?.distractorType || !a.choice.step) continue;
        const key =
          a.choice.distractorType + '::' + a.choice.step.stepType + '::' + a.problem.unit.name;
        const cur = dBuckets.get(key);
        if (cur) {
          cur.count += 1;
          if (a.problem.subUnit?.name) cur.subUnitNames.add(a.problem.subUnit.name);
        } else {
          dBuckets.set(key, {
            count: 1,
            distractorType: a.choice.distractorType,
            stepType: a.choice.step.stepType,
            unitName: a.problem.unit.name,
            subUnitNames: new Set<string>(a.problem.subUnit?.name ? [a.problem.subUnit.name] : []),
          });
        }
      }
      const top3 = [...dBuckets.values()].sort((a, b) => b.count - a.count).slice(0, 3);
      if (top3.length > 0) {
        return top3.map((b, i) => ({
          num: String(i + 1).padStart(2, '0'),
          title: this.distractorTitle(b, lang),
          desc: this.distractorDesc(b, lang),
          count: b.count,
        }));
      }
    }

    const notes = await this.prisma.wrongNote.findMany({
      where: { userId },
      include: { problem: { include: { unit: true, subUnit: true } } },
    });

    if (notes.length === 0) {
      return [
        {
          num: '01',
          title: lang !== 'ko' ? AI_COACH_EN.patterns.emptyTitle : '데이터 누적 중',
          desc:
            lang !== 'ko'
              ? AI_COACH_EN.patterns.emptyDesc
              : '오답이 누적되면 AI가 패턴을 자동 분석합니다 (5건 이상 권장).',
          count: 0,
        },
      ];
    }

    type Bucket = { count: number; errorType: string; unitName: string; subUnitNames: Set<string> };
    const buckets = new Map<string, Bucket>();
    for (const n of notes) {
      const errorType = errorTypeFromErrorCodes(
        normalizeErrorCodes(n.errorCodes as ErrorCode[] | undefined, n.errorType as ErrorType),
        n.errorType as ErrorType,
      );
      const key = errorType + '::' + n.problem.unit.name;
      const cur = buckets.get(key);
      if (cur) {
        cur.count += n.occurrences;
        if (n.problem.subUnit?.name) cur.subUnitNames.add(n.problem.subUnit.name);
      } else {
        buckets.set(key, {
          count: n.occurrences,
          errorType,
          unitName: n.problem.unit.name,
          subUnitNames: new Set<string>(n.problem.subUnit?.name ? [n.problem.subUnit.name] : []),
        });
      }
    }

    const top3 = [...buckets.values()].sort((a, b) => b.count - a.count).slice(0, 3);
    return top3.map((b, i) => ({
      num: String(i + 1).padStart(2, '0'),
      title: this.patternTitle(b, lang),
      desc: this.patternDesc(b, lang),
      count: b.count,
    }));
  }

  private localUnit(name: string, lang: Lang) {
    return lang !== 'ko' ? (UNIT_NAME_EN[name] ?? name) : name;
  }
  private localSub(name: string, lang: Lang) {
    return lang !== 'ko' ? (SUB_UNIT_NAME_EN[name] ?? name) : name;
  }

  private distractorTitle(
    b: { distractorType: string; stepType: string; unitName: string; subUnitNames: Set<string> },
    lang: Lang,
  ): string {
    const subs = [...b.subUnitNames].map((s) => this.localSub(s, lang));
    const subLabel =
      subs.length === 1
        ? ` · ${subs[0]}`
        : subs.length > 1
          ? lang !== 'ko'
            ? ` (${subs.length} areas)`
            : ` (${subs.length}개 영역)`
          : '';
    const unit = this.localUnit(b.unitName, lang);
    if (lang !== 'ko') {
      const stepLabel =
        AI_COACH_EN.patterns.stepLabel[b.stepType as keyof typeof AI_COACH_EN.patterns.stepLabel] ??
        'solving';
      const dtTitle =
        AI_COACH_EN.patterns.distractorTitle[
          b.distractorType as keyof typeof AI_COACH_EN.patterns.distractorTitle
        ] ?? 'wrong choice';
      return `${unit}${subLabel} — "${dtTitle}" at ${stepLabel}`;
    }
    const STEP_LABEL: Record<string, string> = {
      CONCEPT: '개념 선택',
      PROCESS: '풀이 과정',
      ANSWER: '최종 답',
    };
    const DT_TITLE: Record<string, string> = {
      CONCEPT_CONFUSION: '다른 개념과 혼동',
      CALC_ERROR: '계산 단계 실수',
      PROCESS_SKIP: '풀이 단계 누락',
      TIME_PRESSURE_GUESS: '시간 압박 추측',
    };
    return `${unit}${subLabel} — ${STEP_LABEL[b.stepType] ?? '풀이'} 단계의 「${DT_TITLE[b.distractorType] ?? '오선택'}」`;
  }

  private distractorDesc(
    b: {
      count: number;
      distractorType: string;
      stepType: string;
      unitName: string;
      subUnitNames: Set<string>;
    },
    lang: Lang,
  ): string {
    const unit = this.localUnit(b.unitName, lang);
    if (lang !== 'ko') {
      const sl =
        AI_COACH_EN.patterns.stepLabelLong[
          b.stepType as keyof typeof AI_COACH_EN.patterns.stepLabelLong
        ] ?? 'solving';
      const dd =
        AI_COACH_EN.patterns.distractorDesc[
          b.distractorType as keyof typeof AI_COACH_EN.patterns.distractorDesc
        ] ?? 'review your approach.';
      return `${b.count}× in ${unit} at ${sl} — ${dd}`;
    }
    const STEP_LABEL: Record<string, string> = {
      CONCEPT: '1단계(개념 선택)',
      PROCESS: '2단계(풀이 과정)',
      ANSWER: '3단계(최종 답)',
    };
    const DT_DESC: Record<string, string> = {
      CONCEPT_CONFUSION:
        '인접 개념과 자주 혼동합니다 — 두 개념의 적용 조건을 비교 표로 정리하면 효과적입니다.',
      CALC_ERROR:
        '풀이 방향은 맞지만 부호/지수/대입에서 실수합니다 — 풀이 직후 즉시 한 번 검산하는 습관이 필요합니다.',
      PROCESS_SKIP:
        '핵심 풀이 단계를 빠뜨립니다 — 표준 풀이 템플릿을 외워 누락 단계를 체크리스트로 점검하세요.',
      TIME_PRESSURE_GUESS:
        '시간 압박 시 다른 문제 답이나 직관에 의지합니다 — 풀이 시간 분배 훈련과 표준 패턴 정착이 필요합니다.',
    };
    return `${unit} 단원의 ${STEP_LABEL[b.stepType] ?? '풀이'}에서 ${b.count}회 — ${DT_DESC[b.distractorType] ?? '풀이 점검 필요'}`;
  }

  private patternTitle(
    b: { errorType: string; unitName: string; subUnitNames: Set<string> },
    lang: Lang,
  ): string {
    const subs = [...b.subUnitNames].map((s) => this.localSub(s, lang));
    const subLabel =
      subs.length === 1
        ? ` · ${subs[0]}`
        : subs.length > 1
          ? lang !== 'ko'
            ? ` (${subs.length} areas)`
            : ` (${subs.length}개 영역)`
          : '';
    const unit = this.localUnit(b.unitName, lang);
    if (lang !== 'ko') {
      const t =
        AI_COACH_EN.patterns.etypeTitle[
          b.errorType as keyof typeof AI_COACH_EN.patterns.etypeTitle
        ] ?? 'review needed';
      return `${unit}${subLabel} — ${t}`;
    }
    const ETYPE_TITLE: Record<string, string> = {
      CONCEPT_MISUNDERSTANDING: '개념 적용 단계 누락',
      CALCULATION_MISTAKE: '계산 오류 누적',
      TIME_SHORTAGE: '시간 압박 시 풀이 붕괴',
      OTHER: '풀이 흐름 점검 필요',
    };
    return `${unit}${subLabel} — ${ETYPE_TITLE[b.errorType] ?? '풀이 점검'}`;
  }

  private patternDesc(
    b: { count: number; errorType: string; unitName: string; subUnitNames: Set<string> },
    lang: Lang,
  ): string {
    const unit = this.localUnit(b.unitName, lang);
    if (lang !== 'ko') {
      const d =
        AI_COACH_EN.patterns.etypeDesc[
          b.errorType as keyof typeof AI_COACH_EN.patterns.etypeDesc
        ] ?? AI_COACH_EN.patterns.etypeDesc.OTHER;
      return `${b.count}× in ${unit} — ${d}`;
    }
    const ETYPE_DESC: Record<string, string> = {
      CONCEPT_MISUNDERSTANDING:
        '핵심 정의·정리 적용 단계에서 빈번히 누락하거나 잘못 적용합니다. 단원 기본 개념의 재정착이 필요합니다.',
      CALCULATION_MISTAKE:
        '풀이 흐름은 맞지만 부호·지수·대입 등 계산 단계에서 오류가 반복됩니다. 단계별 검증 습관이 필요합니다.',
      TIME_SHORTAGE:
        '난이도 높은 문항에서 시간이 부족해 풀이를 완성하지 못합니다. 표준 풀이 패턴을 정착해 처리 속도를 높여야 합니다.',
      OTHER: '복합 요인이 작용하는 패턴입니다. 풀이 과정을 처음부터 다시 점검하는 것을 권장합니다.',
    };
    return `${unit} 단원에서 ${b.count}회 누적 — ${ETYPE_DESC[b.errorType] ?? ETYPE_DESC.OTHER}`;
  }

  async mentorMessage(userId: string, week: string, lang: Lang = 'ko') {
    const r = await this.prisma.weeklyReport.findFirst({
      where: { userId },
      orderBy: { weekStart: 'desc' },
    });

    // 이전에는 DB의 mentor 메시지가 있으면 그대로 반환했지만, strength/nextGoal 이
    // 하드코딩이라 환각이었음. 이제 항상 실 사용자 데이터로 동적 생성한다.
    // (DB에 mentor 메시지가 있어도 message 본문만 사용, strength/nextGoal 은 재계산)
    const since = new Date();
    since.setDate(since.getDate() - 7);
    const [attempts, masteries, weakest, strongest] = await Promise.all([
      this.prisma.attempt.findMany({ where: { userId, createdAt: { gte: since } } }),
      this.prisma.masterySnapshot.findMany({ where: { userId }, include: { unit: true } }),
      this.prisma.masterySnapshot.findFirst({
        where: { userId },
        orderBy: { score: 'asc' },
        include: { unit: true },
      }),
      this.prisma.masterySnapshot.findFirst({
        where: { userId },
        orderBy: { score: 'desc' },
        include: { unit: true },
      }),
    ]);

    const correctCount = attempts.filter((a) => a.isCorrect).length;
    const acc = attempts.length > 0 ? Math.round((correctCount / attempts.length) * 100) : 0;
    const avgMastery =
      masteries.length > 0
        ? Math.round(masteries.reduce((s, m) => s + m.score, 0) / masteries.length)
        : 0;
    const weakUnit = weakest
      ? this.localUnit(weakest.unit.name, lang)
      : lang !== 'ko'
        ? 'your weak unit'
        : '약점 단원';
    const strongUnit = strongest
      ? this.localUnit(strongest.unit.name, lang)
      : lang !== 'ko'
        ? 'your strong unit'
        : '강점 단원';

    let message: string;
    if (lang !== 'ko') {
      const dict = pickCoach(lang);
      if (attempts.length === 0) message = dict.mentor.nothingThisWeek;
      else if (acc >= 80) message = dict.mentor.high(attempts.length, acc, weakUnit);
      else if (acc >= 60) message = dict.mentor.mid(attempts.length, acc, strongUnit, weakUnit);
      else message = dict.mentor.low(acc, weakUnit);
    } else {
      if (attempts.length === 0)
        message = '이번 주 학습 데이터가 비어있어요. 작은 한 걸음부터 다시 시작해봐요.';
      else if (acc >= 80)
        message = `이번 주 ${attempts.length}문제를 풀고 정답률 ${acc}%를 유지했어요. 정확도가 안정 구간에 들어섰으니, ${weakUnit} 보강에 시간을 더 투자하면 등급 상승 폭이 커집니다.`;
      else if (acc >= 60)
        message = `이번 주 ${attempts.length}문제 풀이, 정답률 ${acc}%. ${strongUnit}의 안정성을 유지하면서 ${weakUnit}의 풀이 패턴을 정착시키면 다음 주 정답률이 +5%p 가능합니다.`;
      else
        message = `이번 주 정답률 ${acc}% — 양보다 질이 필요한 시점이에요. ${weakUnit} 한 단원에 집중하고, 풀이 직후 즉시 복기하는 습관을 만들면 다음 주에 의미 있는 변화를 만들 수 있어요.`;
    }

    const mentorDict = pickCoach(lang);
    const strength = strongest
      ? lang !== 'ko'
        ? mentorDict.mentor.strengthTpl(strongUnit, Math.round(strongest.score))
        : `${strongest.unit.name} 안정 (숙련도 ${Math.round(strongest.score)}%)`
      : lang !== 'ko'
        ? mentorDict.mentor.dataAccumulating
        : '데이터 누적 중';
    const nextGoal = weakest
      ? lang !== 'ko'
        ? mentorDict.mentor.nextGoalTpl(
            weakUnit,
            Math.round(weakest.score),
            Math.min(95, Math.round(weakest.score) + 10),
          )
        : `${weakest.unit.name} 숙련도 ${Math.round(weakest.score)}% → ${Math.min(95, Math.round(weakest.score) + 10)}% 도달`
      : lang !== 'ko'
        ? mentorDict.mentor.nextGoalNoMastery(avgMastery)
        : `평균 숙련도 ${avgMastery}% 유지`;

    // DB mentor 메시지가 있고 KO 모드면 그 본문을 사용; 그 외에는 동적 생성.
    const useDbMessage = !!(r?.mentorMessage && lang === 'ko');
    return {
      week: r?.isoWeek ?? week,
      generatedAt: r?.generatedAt ?? new Date(),
      message: useDbMessage ? r!.mentorMessage : message,
      strength,
      nextGoal,
    };
  }

  private formatAgo(d: Date, lang: Lang): string {
    const diffMs = Date.now() - new Date(d).getTime();
    const m = Math.floor(diffMs / 60000);
    if (lang !== 'ko') {
      if (m < 1) return 'just now';
      if (m < 60) return `${m} min ago`;
      const h = Math.floor(m / 60);
      if (h < 24) return `${h} h ago`;
      return `${Math.floor(h / 24)} d ago`;
    }
    if (m < 1) return '방금';
    if (m < 60) return `${m}분 전`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}시간 전`;
    return `${Math.floor(h / 24)}일 전`;
  }
}
