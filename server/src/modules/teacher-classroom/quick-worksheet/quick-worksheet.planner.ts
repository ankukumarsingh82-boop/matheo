import { Injectable } from '@nestjs/common';
import { KbQuestionRepository } from '../../kb/kb-question.repository';
import { allocateChaptersToSlots } from './chapter-allocator';
import {
  difficultyBandsForProfile,
  kbQuestionTypesForSection,
  mapSectionTypeToKbType,
  marksFilterForSectionType,
  pickTargetDifficulty,
  rankCandidates,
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
import { buildHardExcludeByKbType } from './usage-policy';
import { validateQuickWorksheet } from './validator';

@Injectable()
export class QuickWorksheetPlanner {
  constructor(private readonly kbRepo: KbQuestionRepository) {}

  async planQuickWorksheet(
    request: QuickWorksheetRequest,
    recentUsageIds: string[] = [],
    /** Lifetime distinct question IDs used by this teacher (for 80% hard rule). */
    teacherLifetimeUsedIds: string[] = [],
  ): Promise<QuickGeneratedWorksheet> {
    const poolIdsByKbType = new Map<string, string[]>();
    for (const section of request.sections) {
      const kbType = mapSectionTypeToKbType(section.questionType);
      if (poolIdsByKbType.has(kbType)) continue;
      const aliases = kbQuestionTypesForSection(section.questionType);
      const poolIds = await this.kbRepo.fetchQuestionIdsForSelections(
        request.chapterSelections,
        aliases,
      );
      poolIdsByKbType.set(kbType, poolIds);
    }

    const hardExcludeByKbType = buildHardExcludeByKbType({
      poolIdsByKbType,
      teacherUsedIds: teacherLifetimeUsedIds,
    });

    const context: PlannerContext = {
      request,
      usedQuestionIds: new Set(),
      usedDuplicateClusters: new Set(),
      reasoningGraphCounts: new Map(),
      recentUsageIds: new Set(recentUsageIds),
      hardExcludeByKbType,
    };

    const baseSlots = expandSectionsToSlots(request);
    const allStats = await this.kbRepo.fetchChapterQuestionStatsForSelections(
      request.chapterSelections,
    );
    const chapterSlots = allocateChaptersToSlots(baseSlots, request.chapterSelections, allStats);

    const sections: QuickGeneratedSection[] = [];
    const coverage = new Map<string, { planned: number; actual: number }>();

    for (const section of request.sections) {
      const sectionSlots = chapterSlots.filter((slot) => slot.sectionId === section.id);
      const kbTypes = kbQuestionTypesForSection(section.questionType);
      const blueprints = await Promise.all(
        [...new Set(sectionSlots.map((slot) => `${slot.documentId}:${slot.chapterNumber}`))].map(
          (key) => {
            const [documentId, chapterNumber] = key.split(':');
            return this.kbRepo.fetchConceptBlueprint(documentId, Number(chapterNumber));
          },
        ),
      );
      const conceptSlots = allocateConceptsToSlots(
        sectionSlots.map((slot, index) => ({
          ...slot,
          targetDifficulty: pickTargetDifficulty(request.difficulty, index),
        })),
        allStats,
        blueprints.flat(),
        kbTypes,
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

      if (failedSlots.length) {
        for (const slot of failedSlots) {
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

  private async fillSlot(
    slot: PlannerSlot,
    context: PlannerContext,
    request: QuickWorksheetRequest,
    relaxed = false,
  ): Promise<QuickWorksheetQuestion | null> {
    const kbTypes = kbQuestionTypesForSection(slot.sectionQuestionType);
    const kbType = kbTypes[0];
    const marksFilter = marksFilterForSectionType(slot.sectionQuestionType);
    const bands = difficultyBandsForProfile(request.difficulty);
    const hardExclude = context.hardExcludeByKbType.get(kbType) ?? new Set<string>();
    const excludeIds = [...new Set([...context.usedQuestionIds, ...hardExclude])];

    const candidates = await this.kbRepo.fetchCandidatesForSlot({
      ...(relaxed
        ? { chapterSelections: request.chapterSelections }
        : {
            documentId: slot.documentId,
            chapterNumbers: [slot.chapterNumber],
          }),
      concept: relaxed ? undefined : slot.concept || undefined,
      questionType: kbType,
      questionTypes: kbTypes,
      difficultyBands: bands,
      ...marksFilter,
      excludeIds,
      limit: 50,
    });

    const ranked = rankCandidates(candidates, slot.targetDifficulty, context.recentUsageIds);
    const selected = ranked.find((candidate) => canUseCandidate(candidate, context));
    if (!selected) return null;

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
      primaryConcept: selected.primaryConcept,
      bloomLevel: selected.bloomLevel,
      difficulty: selected.difficulty,
      chapterNumber: selected.chapterNumber,
      metadata: {
        kbQuestionId: selected.id,
        documentId: selected.documentId,
        concepts: selected.concepts,
        expectedTimeSec: selected.expectedTimeSec,
        qualityScore: selected.qualityScore,
      },
    };
  }
}
