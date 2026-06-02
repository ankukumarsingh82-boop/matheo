import { Prisma } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { Lang } from '../../../common/i18n/current-lang.decorator';
import { UNIT_NAME_EN, SUB_UNIT_NAME_EN, RECOMMENDATION_EN } from '../../../common/i18n/content-en';
import { UNIT_NAME_HI, SUB_UNIT_NAME_HI, RECOMMENDATION_HI } from '../../../common/i18n/content-hi';

/**
 * "오답 집중" — 마스터되지 않은 오답이 가장 많이 누적된 단원을 추천.
 */
@Injectable()
export class FocusOnMistakesStrategy {
  constructor(private readonly prisma: PrismaService) {}

  async recommend(userId: string, lang: Lang = 'ko') {
    const [top] = await this.prisma.$queryRaw<
      Array<{
        unitId: string;
        unitName: string;
        subUnitName: string | null;
        occurrences: number;
        totalNotes: number;
      }>
    >(Prisma.sql`
      with scoped as (
        select
          wn."occurrences",
          p."unitId",
          p."subUnitId"
        from "WrongNote" wn
        join "Problem" p on p."id" = wn."problemId"
        where wn."userId" = ${userId}
          and wn."status" <> 'MASTERED'
      ),
      bucketed as (
        select
          "unitId",
          "subUnitId",
          sum("occurrences")::int as "occurrences"
        from scoped
        group by "unitId", "subUnitId"
      ),
      unit_totals as (
        select
          "unitId",
          count(*)::int as "totalNotes"
        from scoped
        group by "unitId"
      )
      select
        b."unitId" as "unitId",
        u."name" as "unitName",
        su."name" as "subUnitName",
        b."occurrences" as "occurrences",
        ut."totalNotes" as "totalNotes"
      from bucketed b
      join unit_totals ut on ut."unitId" = b."unitId"
      join "Unit" u on u."id" = b."unitId"
      left join "SubUnit" su on su."id" = b."subUnitId"
      order by
        b."occurrences" desc,
        ut."totalNotes" desc,
        u."name" asc,
        su."name" asc nulls first
      limit 1
    `);

    if (!top) {
      return null;
    }
    const totalNotes = Number(top.totalNotes);
    const subUnitName = top.subUnitName ?? '';

    if (lang !== 'ko') {
      const D = lang === 'hi' ? RECOMMENDATION_HI : RECOMMENDATION_EN;
      const unitLocal =
        lang === 'hi'
          ? (UNIT_NAME_HI[top.unitName] ?? UNIT_NAME_EN[top.unitName] ?? top.unitName)
          : (UNIT_NAME_EN[top.unitName] ?? top.unitName);
      const subLocal =
        lang === 'hi'
          ? (SUB_UNIT_NAME_HI[subUnitName] ?? SUB_UNIT_NAME_EN[subUnitName] ?? subUnitName)
          : (SUB_UNIT_NAME_EN[subUnitName] ?? subUnitName);
      return {
        tag: D.tagFocus,
        tagColor: '#8B3A1F',
        unitId: top.unitId,
        unit: D.focusUnit(unitLocal, subLocal),
        title: subUnitName ? D.focusTitleSub(subLocal) : D.focusTitleUnit(unitLocal),
        reason: D.focusReason(top.occurrences, totalNotes),
        time: this.estimateTime(top.occurrences, lang),
        type: lang === 'hi' ? 'इंटरैक्टिव अभ्यास' : 'Interactive practice',
        icon: 'Layers',
      };
    }
    return {
      tag: '오답 집중',
      tagColor: '#8B3A1F',
      unitId: top.unitId,
      unit: `${top.unitName} · ${subUnitName || '핵심 영역'}`,
      title: subUnitName ? `${subUnitName} 한 번에 끝내기` : `${top.unitName} 약점 보강`,
      reason: `누적 오답 ${top.occurrences}회 (${totalNotes}문제) — 즉시 보강 필요`,
      time: this.estimateTime(top.occurrences, lang),
      type: '인터랙티브 학습',
      icon: 'Layers',
    };
  }

  private estimateTime(occurrences: number, lang: Lang = 'ko'): string {
    // 한 문제 마스터 ≈ 4분 + 누적당 +2분, 최대 45분
    const min = Math.min(45, 8 + occurrences * 2);
    if (lang === 'hi') return `${min} मिनट`;
    return lang !== 'ko' ? `${min} min` : `${min}분`;
  }
}
