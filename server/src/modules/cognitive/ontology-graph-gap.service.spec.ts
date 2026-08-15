import {
  OntologyGraphGapEvidenceKind,
  OntologyGraphGapStatus,
  OntologyGraphGapSuggestedAction,
} from '@prisma/client';
import {
  evidenceTargetsForQuestionLevelVia,
  GRAPH_GAP_PROMOTE_THRESHOLD,
  isQuestionLevelPolarityVia,
  OntologyGraphGapService,
  pickSuggestedSkillId,
} from './ontology-graph-gap.service';

describe('ontology-graph-gap helpers', () => {
  it('detects question-level polarity vias', () => {
    expect(isQuestionLevelPolarityVia('via question misconception evidence')).toBe(true);
    expect(isQuestionLevelPolarityVia('via question error evidence')).toBe(true);
    expect(isQuestionLevelPolarityVia('via strength evidence')).toBe(true);
    expect(isQuestionLevelPolarityVia('via misconception link')).toBe(false);
    expect(isQuestionLevelPolarityVia('via strength link')).toBe(false);
  });

  it('skips error-only targets when no misc tagged', () => {
    expect(
      evidenceTargetsForQuestionLevelVia({
        via: 'via question error evidence',
        taggedMisconceptionIds: [],
        taggedStrengthIds: [],
      }),
    ).toEqual([]);
  });

  it('maps misconception / strength targets', () => {
    expect(
      evidenceTargetsForQuestionLevelVia({
        via: 'via question misconception evidence',
        taggedMisconceptionIds: ['M1038'],
        taggedStrengthIds: ['ST1'],
      }),
    ).toEqual([
      { evidenceKind: OntologyGraphGapEvidenceKind.MISCONCEPTION, evidenceId: 'M1038' },
    ]);
    expect(
      evidenceTargetsForQuestionLevelVia({
        via: 'via strength evidence',
        taggedMisconceptionIds: ['M1'],
        taggedStrengthIds: ['ST9'],
      }),
    ).toEqual([{ evidenceKind: OntologyGraphGapEvidenceKind.STRENGTH, evidenceId: 'ST9' }]);
  });

  it('prefers a tagged skill under the concept', () => {
    expect(
      pickSuggestedSkillId({
        conceptId: 'C0135',
        taggedSkillIds: ['S0999', 'S0514'],
        skills: [
          { skillId: 'S0999', conceptId: 'C0001' },
          { skillId: 'S0514', conceptId: 'C0135' },
        ],
      }),
    ).toBe('S0514');
    expect(
      pickSuggestedSkillId({
        conceptId: 'C0135',
        taggedSkillIds: ['S0999'],
        skills: [{ skillId: 'S0999', conceptId: 'C0001' }],
      }),
    ).toBeNull();
  });
});

describe('OntologyGraphGapService', () => {
  const baseGap = {
    id: 'gap1',
    conceptId: 'C0135',
    evidenceKind: OntologyGraphGapEvidenceKind.MISCONCEPTION,
    evidenceId: 'M1038',
    suggestedSkillId: 'S0514',
    suggestedAction: OntologyGraphGapSuggestedAction.LINK_EXISTING_SKILL,
    occurrenceCount: 1,
    lastSubmissionId: 'sub1',
    lastAttemptId: 'a1',
    lastQuestionNumber: '2',
    samplePrompt: 'prompt',
    sampleRationale: 'rationale',
    status: OntologyGraphGapStatus.OPEN,
    reviewId: null as string | null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function makePrisma(store: { gap: typeof baseGap | null; reviews: unknown[] }) {
    return {
      ontologyGraphGap: {
        findUnique: jest.fn(async () => store.gap),
        create: jest.fn(async ({ data }: { data: Partial<typeof baseGap> }) => {
          store.gap = { ...baseGap, ...data, id: 'gap1', occurrenceCount: 1 };
          return store.gap;
        }),
        update: jest.fn(
          async ({
            data,
          }: {
            data: Record<string, unknown>;
          }) => {
            if (!store.gap) throw new Error('missing gap');
            const next = { ...store.gap };
            if (data.occurrenceCount && typeof data.occurrenceCount === 'object') {
              const inc = (data.occurrenceCount as { increment?: number }).increment ?? 0;
              next.occurrenceCount += inc;
            }
            for (const [k, v] of Object.entries(data)) {
              if (k === 'occurrenceCount') continue;
              (next as Record<string, unknown>)[k] = v;
            }
            store.gap = next;
            return store.gap;
          },
        ),
      },
      ontologyTagReview: {
        create: jest.fn(async ({ data }: { data: unknown }) => {
          const review = { id: 'rev-gap-1', ...(data as object) };
          store.reviews.push(review);
          return review;
        }),
      },
    };
  }

  it('creates gap on first occurrence and does not promote before N=3', async () => {
    const store = { gap: null as typeof baseGap | null, reviews: [] as unknown[] };
    const svc = new OntologyGraphGapService(makePrisma(store) as never);
    const r = await svc.recordQuestionLevelGap({
      userId: 'u1',
      conceptId: 'C0135',
      evidenceKind: OntologyGraphGapEvidenceKind.MISCONCEPTION,
      evidenceId: 'M1038',
      suggestedSkillId: 'S0514',
      submissionId: 'sub1',
      attemptId: 'a1',
      questionNumber: '2',
      samplePrompt: 'q',
      sampleRationale: 'r',
    });
    expect(r.occurrenceCount).toBe(1);
    expect(r.promoted).toBe(false);
    expect(store.reviews).toHaveLength(0);
  });

  it('does not inflate count on same submission+question replay', async () => {
    const store = {
      gap: { ...baseGap, occurrenceCount: 2 },
      reviews: [] as unknown[],
    };
    const svc = new OntologyGraphGapService(makePrisma(store) as never);
    const r = await svc.recordQuestionLevelGap({
      userId: 'u1',
      conceptId: 'C0135',
      evidenceKind: OntologyGraphGapEvidenceKind.MISCONCEPTION,
      evidenceId: 'M1038',
      suggestedSkillId: 'S0514',
      submissionId: 'sub1',
      attemptId: 'a1-replay',
      questionNumber: '2',
      samplePrompt: 'q2',
    });
    expect(r.occurrenceCount).toBe(2);
    expect(r.promoted).toBe(false);
    expect(store.reviews).toHaveLength(0);
  });

  it('promotes exactly once at N=3', async () => {
    const store = {
      gap: {
        ...baseGap,
        occurrenceCount: 2,
        lastSubmissionId: 'sub2',
        lastQuestionNumber: '1',
      },
      reviews: [] as unknown[],
    };
    const prisma = makePrisma(store);
    const svc = new OntologyGraphGapService(prisma as never);

    const r = await svc.recordQuestionLevelGap({
      userId: 'u1',
      conceptId: 'C0135',
      evidenceKind: OntologyGraphGapEvidenceKind.MISCONCEPTION,
      evidenceId: 'M1038',
      suggestedSkillId: 'S0514',
      submissionId: 'sub3',
      attemptId: 'a3',
      questionNumber: '2',
      samplePrompt: 'wire me',
    });

    expect(r.occurrenceCount).toBe(GRAPH_GAP_PROMOTE_THRESHOLD);
    expect(r.promoted).toBe(true);
    expect(r.reviewId).toBe('rev-gap-1');
    expect(store.reviews).toHaveLength(1);
    expect(store.gap?.status).toBe(OntologyGraphGapStatus.PROMOTED);

    // Fourth distinct occurrence must not create another review.
    store.gap = {
      ...store.gap!,
      lastSubmissionId: 'sub3',
      lastQuestionNumber: '2',
    };
    const r2 = await svc.recordQuestionLevelGap({
      userId: 'u1',
      conceptId: 'C0135',
      evidenceKind: OntologyGraphGapEvidenceKind.MISCONCEPTION,
      evidenceId: 'M1038',
      suggestedSkillId: 'S0514',
      submissionId: 'sub4',
      attemptId: 'a4',
      questionNumber: '3',
    });
    expect(r2.promoted).toBe(false);
    expect(store.reviews).toHaveLength(1);
    expect(prisma.ontologyTagReview.create).toHaveBeenCalledTimes(1);
    const payload = (prisma.ontologyTagReview.create as jest.Mock).mock.calls[0][0]
      .data.proposedJson;
    expect(payload.kind).toBe('GRAPH_GAP');
    expect(payload.conceptId).toBe('C0135');
    expect(payload.evidenceId).toBe('M1038');
  });
});
