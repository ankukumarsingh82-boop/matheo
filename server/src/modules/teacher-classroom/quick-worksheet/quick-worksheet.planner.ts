import { Injectable } from '@nestjs/common';
import { kbFiguresToWorksheetMeta } from '../../kb/kb-figures';
import { KbQuestionRepository } from '../../kb/kb-question.repository';
import { allocateChaptersToSlots } from './chapter-allocator';
import {
  chapterPoolKey,
  groupSelectionsByPool,
  hardExcludePoolKey,
  primarySelections,
} from './chapter-pool';
import {
  difficultyBandsForProfile,
  difficultyConstraintForSection,
  kbQuestionTypesForSection,
  mapSectionTypeToKbType,
  matchesDifficultyConstraint,
  pickTargetDifficulty,
  rankCandidates,
  rankShortEasyBloomFallback,
  SHORT_EASY_BLOOM_FALLBACK_CONSTRAINT,
} from './candidate-ranker';
import { allocateConceptsToSlots } from './concept-allocator';
import { canUseCandidate, markCandidateUsed } from './constraints';
import { orderQuestionsByBloom } from './ordering';
import { expandSectionsToSlots } from './section-expander';
import type {
  PlannerContext,
  PlannerSlot,
  QuickGeneratedSection,
  QuickGeneratedWorksheet,
  QuickWorksheetQuestion,
  QuickWorksheetRequest,
} from './types';
import { buildHardExcludeByChapterAndKbType } from './usage-policy';
import { validateQuickWorksheet } from './validator';
import { buildDumpAllWorksheet } from './dump-all-new-ingest';

@Injectable()
export class QuickWorksheetPlanner {
  constructor(private readonly kbRepo: KbQuestionRepository) {}

  async planQuickWorksheet(
    request: QuickWorksheetRequest,
    recentUsageIds: string[] = [],
    /** Distinct question IDs published to this class (for 80% hard rule). */
    classUsedIds: string[] = [],
  ): Promise<QuickGeneratedWorksheet> {
    const pools = groupSelectionsByPool(request.chapterSelections);
    const poolIdsByChapterAndKbType = new Map<string, string[]>();
    for (const section of request.sections) {
      const kbType = mapSectionTypeToKbType(section.questionType);
      const aliases = kbQuestionTypesForSection(section.questionType);
      for (const [poolKey, selections] of pools) {
        const key = hardExcludePoolKey(poolKey, kbType);
        if (poolIdsByChapterAndKbType.has(key)) continue;
        const poolIds = await this.kbRepo.fetchQuestionIdsForSelections(selections, aliases);
        poolIdsByChapterAndKbType.set(key, poolIds);
      }
    }

    const hardExcludeByChapterAndKbType = buildHardExcludeByChapterAndKbType({
      poolIdsByChapterAndKbType,
      usedIds: classUsedIds,
    });

    const context: PlannerContext = {
      request,
      usedQuestionIds: new Set(),
      usedDuplicateClusters: new Set(),
      reasoningGraphCounts: new Map(),
      recentUsageIds: new Set([...recentUsageIds, ...classUsedIds]),
      hardExcludeByChapterAndKbType,
    };

    const baseSlots = expandSectionsToSlots(request);
    const [allStats, remainingStats] = await Promise.all([
      this.kbRepo.fetchChapterQuestionStatsForSelections(request.chapterSelections),
      classUsedIds.length
        ? this.kbRepo.fetchChapterQuestionStatsForSelections(
            request.chapterSelections,
            undefined,
            classUsedIds,
          )
        : Promise.resolve(null),
    ]);
    const unusedStats = remainingStats ?? allStats;
    const chapterSlots = allocateChaptersToSlots(
      baseSlots,
      primarySelections(request.chapterSelections),
      allStats,
    );

    const sections: QuickGeneratedSection[] = [];
    const coverage = new Map<string, { planned: number; actual: number }>();

    for (const section of request.sections) {
      const sectionSlots = chapterSlots.filter((slot) => slot.sectionId === section.id);
      const kbTypes = kbQuestionTypesForSection(section.questionType);
      const conceptSlots = allocateConceptsToSlots(
        sectionSlots.map((slot, index) => ({
          ...slot,
          targetDifficulty: pickTargetDifficulty(request.difficulty, index, request.subject),
        })),
        unusedStats,
        kbTypes,
        allStats,
      );

      const sectionQuestions: QuickWorksheetQuestion[] = [];
      const failedSlots: PlannerSlot[] = [];

      for (const slot of conceptSlots) {
        const question = await this.fillSlot(slot, context, request);
        if (question) {
          sectionQuestions.push(question);
          const conceptKey = question.primaryConcept ?? 'general';
          const entry = coverage.get(conceptKey) ?? { planned: 0, actual: 0 };
          entry.planned += 1;
          entry.actual += 1;
          coverage.set(conceptKey, entry);
        } else {
          failedSlots.push(slot);
          const conceptKey = slot.concept || 'general';
          const entry = coverage.get(conceptKey) ?? { planned: 0, actual: 0 };
          entry.planned += 1;
          coverage.set(conceptKey, entry);
        }
      }

      let remainingFailed = failedSlots;
      if (remainingFailed.length) {
        const stillFailed: PlannerSlot[] = [];
        for (const slot of remainingFailed) {
          const question = await this.fillSlot(
            { ...slot, concept: '' },
            context,
            request,
            true,
          );
          if (question) {
            sectionQuestions.push(question);
            const conceptKey = question.primaryConcept ?? 'general';
            const entry = coverage.get(conceptKey) ?? { planned: 0, actual: 0 };
            entry.actual += 1;
            coverage.set(conceptKey, entry);
          } else {
            stillFailed.push(slot);
          }
        }
        remainingFailed = stillFailed;
      }

      if (remainingFailed.length && section.questionType === 'short') {
        for (const slot of remainingFailed) {
          const question = await this.fillSlot(
            { ...slot, concept: '' },
            context,
            request,
            true,
            { easyBloomFallback: true },
          );
          if (question) {
            sectionQuestions.push(question);
            const conceptKey = question.primaryConcept ?? 'general';
            const entry = coverage.get(conceptKey) ?? { planned: 0, actual: 0 };
            entry.actual += 1;
            coverage.set(conceptKey, entry);
          }
        }
      }

      const ordered = orderQuestionsByBloom(sectionQuestions).map((question, index) => ({
        ...question,
        position: index,
      }));

      sections.push({
        id: section.id,
        label: section.label,
        questionType: section.questionType,
        marksPerQuestion: section.marksPerQuestion,
        sectionPoints: section.questionCount * section.marksPerQuestion,
        questions: ordered,
      });
    }

    let position = 0;
    const flattenedSections = sections.map((section) => ({
      ...section,
      questions: section.questions.map((question) => {
        const next = { ...question, position };
        position += 1;
        return next;
      }),
    }));

    const summary = {
      sectionCount: flattenedSections.length,
      itemCount: flattenedSections.reduce((sum, section) => sum + section.questions.length, 0),
      totalPoints: flattenedSections.reduce(
        (sum, section) => sum + section.questions.reduce((inner, q) => inner + q.marks, 0),
        0,
      ),
    };

    const title =
      request.bookTitle?.trim() ||
      `Class ${request.classLevel} ${request.subject} Worksheet`;

    return {
      mode: 'quick',
      title,
      classLevel: request.classLevel,
      subject: request.subject,
      difficulty: request.difficulty,
      summary,
      sections: flattenedSections,
      coverageReport: [...coverage.entries()].map(([concept, value]) => ({
        concept,
        planned: value.planned,
        actual: value.actual,
      })),
      validation: validateQuickWorksheet(request, { sections: flattenedSections, summary }),
    };
  }

  async dumpAllNewIngestWorksheet(request: QuickWorksheetRequest): Promise<QuickGeneratedWorksheet> {
    const rows = await this.kbRepo.fetchDumpQuestionsForSelections(request.chapterSelections);
    return buildDumpAllWorksheet(rows, request);
  }

  private async fillSlot(
    slot: PlannerSlot,
    context: PlannerContext,
    request: QuickWorksheetRequest,
    relaxed = false,
    options?: { easyBloomFallback?: boolean },
  ): Promise<QuickWorksheetQuestion | null> {
    const kbTypes = kbQuestionTypesForSection(slot.sectionQuestionType);
    const kbType = kbTypes[0];
    const difficultyConstraint = options?.easyBloomFallback
      ? SHORT_EASY_BLOOM_FALLBACK_CONSTRAINT
      : difficultyConstraintForSection(slot.sectionQuestionType);
    const bands = difficultyBandsForProfile(request.difficulty, request.subject);
    const poolKey = chapterPoolKey(slot);
    const hardExclude =
      context.hardExcludeByChapterAndKbType.get(hardExcludePoolKey(poolKey, kbType)) ?? new Set<string>();
    const excludeIds = [...new Set([...context.usedQuestionIds, ...hardExclude])];
    const sourceGroups = sourceGroupsForSlot(slot, request);

    for (const group of sourceGroups) {
      const candidates = await this.kbRepo.fetchCandidatesForSlot({
        chapterSelections: group,
        concept: relaxed ? undefined : slot.concept || undefined,
        questionType: kbType,
        questionTypes: kbTypes,
        difficultyBands: bands,
        requiredDifficulties: difficultyConstraint?.include,
        allowNullDifficulty: difficultyConstraint?.allowNull,
        excludeIds,
        limit: 80,
      });
      const eligible = candidates.filter((candidate) =>
        matchesDifficultyConstraint(candidate.difficulty, difficultyConstraint),
      );
      const ranked = options?.easyBloomFallback
        ? rankShortEasyBloomFallback(eligible, context.recentUsageIds)
        : rankCandidates(eligible, slot.targetDifficulty, context.recentUsageIds);
      const selected = ranked.find((candidate) => canUseCandidate(candidate, context));
      if (!selected) continue;

      markCandidateUsed(selected, context);
      return {
        kbQuestionId: selected.id,
        position: slot.slotIndex,
        sectionId: slot.sectionId,
        sectionLabel: slot.sectionLabel,
        questionType: slot.sectionQuestionType,
        marks: slot.marksPerQuestion,
        prompt: selected.body,
        answer: selected.answer,
        options: selected.options,
        subQuestions: selected.subQuestions,
        casePassage: selected.casePassage,
        primaryConcept: selected.primaryConcept,
        bloomLevel: selected.bloomLevel,
        difficulty: selected.difficulty,
        chapterNumber: selected.chapterNumber,
        metadata: {
          documentId: selected.documentId,
          reasoningGraph: selected.reasoningGraph,
          ...kbFiguresToWorksheetMeta(selected),
        },
      };
    }

    return null;
  }
}

function sourceGroupsForSlot(
  slot: PlannerSlot,
  request: QuickWorksheetRequest,
): Array<Array<{ documentId: string; chapterNumber: number; canonicalChapterId?: string; sortOrder?: number }>> {
  const sameChapter = slot.canonicalChapterId
    ? request.chapterSelections.filter(
        (selection) => selection.canonicalChapterId === slot.canonicalChapterId,
      )
    : request.chapterSelections.filter(
        (selection) =>
          selection.documentId === slot.documentId && selection.chapterNumber === slot.chapterNumber,
      );
  const pool = sameChapter.length
    ? sameChapter
    : [
        {
          documentId: slot.documentId,
          chapterNumber: slot.chapterNumber,
          canonicalChapterId: slot.canonicalChapterId,
          sortOrder: slot.sortOrder,
        },
      ];

  const grouped = new Map<number, typeof pool>();
  for (const selection of pool) {
    const order = selection.sortOrder ?? 0;
    const list = grouped.get(order) ?? [];
    list.push(selection);
    grouped.set(order, list);
  }
  return [...grouped.keys()]
    .sort((a, b) => a - b)
    .map((order) => grouped.get(order) ?? []);
}
