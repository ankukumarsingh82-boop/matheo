/**
 * Replay ONE local graded homework submission through HomeworkCapture →
 * ontology cognitive profile pipeline, then dump stored rows for manual review.
 *
 * Prerequisites (once):
 *   npx prisma migrate deploy
 *   npm run db:seed-ontology
 *
 * Usage (from matheo/server):
 *   npm run cognitive:replay-one
 *   SUBMISSION_ID=<uuid> npm run cognitive:replay-one
 *
 * Output:
 *   tmp/ontology-profile-review/<submissionId>-<timestamp>.json
 *   tmp/ontology-profile-review/ontology_gaps.csv (append-safe unique keys)
 *
 * Graph-gap close loop (manual):
 *   1. Read GRAPH_GAP reviews / ontology_gaps.csv
 *   2. Edit chapter JSON + global-registry (wire misconceptionCodes / strengths, or add skill)
 *   3. node …/export-global-ontology.mjs && npm run db:seed-ontology
 *   4. Mark review ACCEPTED and gap RESOLVED (API or Prisma Studio)
 */

import fs from 'node:fs';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import {
  AssignmentGradingStatus,
  OntologyGraphGapStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { AppModule } from '../src/app.module';
import { HomeworkCaptureService } from '../src/modules/memory/homework-capture.service';
import { CognitiveProfileService } from '../src/modules/cognitive/cognitive-profile.service';

const prisma = new PrismaClient();
const SERVER_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(SERVER_ROOT, 'tmp', 'ontology-profile-review');

type MarkingShape = {
  awardedMarks?: number;
  totalMarks?: number;
  finalAnswerCorrect?: boolean | null;
  markingRationale?: string | null;
  overallFeedback?: string | null;
  improvementFocus?: string | null;
  conceptualWeaknesses?: Array<{ area?: string; description?: string }>;
  evidence?: {
    misconceptions?: Array<{ errorCode?: string | null }>;
    cognitive?: { bloomLevel?: string | null };
  } | null;
};

function csvEscape(value: string | number | null | undefined): string {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Append-safe: rewrite CSV with unique (conceptId, evidenceKind, evidenceId) keys. */
function appendOntologyGapsCsv(
  csvPath: string,
  gaps: Array<{
    conceptId: string;
    conceptCode: string;
    evidenceKind: string;
    evidenceId: string;
    suggestedSkillId: string | null;
    suggestedAction: string;
    occurrenceCount: number;
    status: string;
    reviewId: string | null;
    lastSubmissionId: string | null;
    lastQuestionNumber: string | null;
    samplePrompt: string | null;
  }>,
): void {
  const header = [
    'conceptId',
    'conceptCode',
    'evidenceKind',
    'evidenceId',
    'suggestedSkillId',
    'suggestedAction',
    'occurrenceCount',
    'status',
    'reviewId',
    'lastSubmissionId',
    'lastQuestionNumber',
    'samplePrompt',
  ];
  const byKey = new Map<string, string[]>();

  if (fs.existsSync(csvPath)) {
    const lines = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(Boolean);
    for (const line of lines.slice(1)) {
      // Best-effort parse for unique-key merge (quoted fields rare in IDs).
      const cols = line.split(',');
      if (cols.length < 4) continue;
      const key = `${cols[0]}|${cols[2]}|${cols[3]}`;
      byKey.set(key, cols);
    }
  }

  for (const g of gaps) {
    const key = `${g.conceptId}|${g.evidenceKind}|${g.evidenceId}`;
    byKey.set(key, [
      csvEscape(g.conceptId),
      csvEscape(g.conceptCode),
      csvEscape(g.evidenceKind),
      csvEscape(g.evidenceId),
      csvEscape(g.suggestedSkillId),
      csvEscape(g.suggestedAction),
      csvEscape(g.occurrenceCount),
      csvEscape(g.status),
      csvEscape(g.reviewId),
      csvEscape(g.lastSubmissionId),
      csvEscape(g.lastQuestionNumber),
      csvEscape((g.samplePrompt ?? '').slice(0, 200)),
    ]);
  }

  const body = [...byKey.values()].map((cols) => cols.join(',')).join('\n');
  fs.writeFileSync(csvPath, `${header.join(',')}\n${body}${body ? '\n' : ''}`);
}

async function ensureOntologyCatalog(): Promise<void> {
  const [chapters, concepts] = await Promise.all([
    prisma.ontologyChapter.count(),
    prisma.ontologyConcept.count(),
  ]);
  console.log(`Ontology catalog: chapters=${chapters} concepts=${concepts}`);
  if (chapters === 0 || concepts === 0) {
    console.warn(
      'WARNING: ontology catalog looks empty. Run: npm run db:seed-ontology',
    );
  }
}

async function listCandidates(limit = 10) {
  const rows = await prisma.assignmentSubmission.findMany({
    where: {
      gradingStatus: AssignmentGradingStatus.COMPLETED,
      questionGrades: { some: { marking: { not: Prisma.DbNull } } },
    },
    orderBy: [{ gradedAt: 'desc' }, { updatedAt: 'desc' }],
    take: limit,
    select: {
      id: true,
      gradedAt: true,
      status: true,
      marksScored: true,
      maxMarks: true,
      student: { select: { id: true, email: true, name: true } },
      assignment: {
        select: {
          title: true,
          classRoom: { select: { gradeLevel: true, name: true } },
          worksheetDraft: { select: { chapterLabel: true, title: true } },
        },
      },
      _count: { select: { questionGrades: true } },
    },
  });
  return rows;
}

async function pickSubmissionId(candidates: Awaited<ReturnType<typeof listCandidates>>) {
  const envId = (process.env.SUBMISSION_ID ?? '').trim();
  if (envId) {
    const found = await prisma.assignmentSubmission.findUnique({
      where: { id: envId },
      select: { id: true, gradingStatus: true },
    });
    if (!found) throw new Error(`SUBMISSION_ID not found: ${envId}`);
    if (found.gradingStatus !== AssignmentGradingStatus.COMPLETED) {
      console.warn(`Submission ${envId} gradingStatus=${found.gradingStatus} (expected COMPLETED)`);
    }
    return envId;
  }
  if (!candidates.length) {
    throw new Error(
      'No COMPLETED submissions with question grades found. Grade a homework first.',
    );
  }
  return candidates[0].id;
}

function questionNumberFromWorksheet(q: {
  position: number;
  questionRef?: string | null;
  metadata?: unknown;
}): string {
  const meta = q.metadata as { originalQuestionNumber?: string | number } | null;
  if (meta?.originalQuestionNumber != null && String(meta.originalQuestionNumber).trim()) {
    return String(meta.originalQuestionNumber).trim();
  }
  if (q.questionRef?.trim()) return q.questionRef.trim();
  return String(q.position + 1);
}

async function loadSubmission(submissionId: string) {
  return prisma.assignmentSubmission.findUniqueOrThrow({
    where: { id: submissionId },
    include: {
      student: { select: { id: true, email: true, name: true, gradeLevel: true } },
      answerCopies: { select: { id: true, metadata: true } },
      questionGrades: {
        orderBy: { questionNumber: 'asc' },
        include: {
          worksheetQuestion: {
            select: {
              id: true,
              position: true,
              questionRef: true,
              prompt: true,
              answer: true,
              marks: true,
              metadata: true,
            },
          },
        },
      },
      assignment: {
        select: {
          id: true,
          title: true,
          classRoom: { select: { gradeLevel: true, name: true } },
          worksheetDraft: {
            select: {
              id: true,
              title: true,
              chapterLabel: true,
              questions: {
                select: {
                  id: true,
                  position: true,
                  questionRef: true,
                  prompt: true,
                  answer: true,
                  marks: true,
                  metadata: true,
                },
              },
            },
          },
        },
      },
    },
  });
}

function classLevelFromGrade(gradeLevel: string | null | undefined): number | null {
  if (!gradeLevel) return null;
  const m = String(gradeLevel).match(/CLASS_(\d+)/);
  return m ? Number(m[1]) : null;
}

async function main() {
  console.log('=== Ontology profile one-submission replay ===');
  await ensureOntologyCatalog();

  const candidates = await listCandidates(10);
  console.log('\nRecent COMPLETED candidates:');
  for (const c of candidates) {
    console.log(
      [
        c.id,
        c.student.email,
        `grades=${c._count.questionGrades}`,
        `marks=${c.marksScored ?? '?'}/${c.maxMarks ?? '?'}`,
        c.assignment.title,
        c.assignment.worksheetDraft?.chapterLabel ?? '(no chapter)',
        c.gradedAt?.toISOString() ?? '',
      ].join(' | '),
    );
  }

  const submissionId = await pickSubmissionId(candidates);
  console.log(`\nSelected submission: ${submissionId}`);

  const submission = await loadSubmission(submissionId);
  // Optional overrides for Class 6 (etc.) content parked on the wrong classroom/draft:
  //   CHAPTER_LABEL="Patterns in Mathematics" GRADE_LEVEL=CLASS_6 SUBMISSION_ID=… npm run cognitive:replay-one
  const chapterLabel =
    (process.env.CHAPTER_LABEL ?? '').trim() ||
    submission.assignment.worksheetDraft?.chapterLabel ||
    null;
  const gradeLevel =
    (process.env.GRADE_LEVEL ?? '').trim() ||
    submission.assignment.classRoom?.gradeLevel ||
    null;
  const classLevel =
    process.env.CLASS_LEVEL != null && String(process.env.CLASS_LEVEL).trim() !== ''
      ? Number(process.env.CLASS_LEVEL)
      : classLevelFromGrade(gradeLevel);
  if ((process.env.CHAPTER_LABEL ?? '').trim() || (process.env.GRADE_LEVEL ?? '').trim()) {
    console.log(
      `Overrides: CHAPTER_LABEL=${chapterLabel ?? '(none)'} GRADE_LEVEL=${gradeLevel ?? '(none)'} classLevel=${classLevel ?? '(none)'}`,
    );
  }

  type QPayload = {
    id: string;
    prompt: string;
    answer: string | null;
    marks: number | null;
    metadata?: unknown;
  };
  const questionByNumber = new Map<string, QPayload>();
  for (const q of submission.assignment.worksheetDraft?.questions ?? []) {
    questionByNumber.set(questionNumberFromWorksheet(q), {
      id: q.id,
      prompt: q.prompt,
      answer: q.answer,
      marks: q.marks,
      metadata: q.metadata,
    });
  }

  const items: Array<{
    questionNumber: string;
    question: string;
    marking: Record<string, unknown>;
    extracted: {
      studentAnswer: string | null;
      studentWork: string | null;
      extractionConfidence: number | null;
      hasStudentWork: boolean;
    };
  }> = [];
  const markingSnapshots: Array<Record<string, unknown>> = [];

  for (const grade of submission.questionGrades) {
    const qn = String(grade.questionNumber);
    const wq: QPayload | undefined = grade.worksheetQuestion
      ? {
          id: grade.worksheetQuestion.id,
          prompt: grade.worksheetQuestion.prompt,
          answer: grade.worksheetQuestion.answer,
          marks: grade.worksheetQuestion.marks,
          metadata: grade.worksheetQuestion.metadata,
        }
      : questionByNumber.get(qn);

    if (!wq) {
      questionByNumber.set(qn, {
        id: grade.worksheetQuestionId ?? `synthetic-${qn}`,
        prompt: grade.prompt,
        answer: null,
        marks: grade.maxMarks,
        metadata: {},
      });
    } else {
      questionByNumber.set(qn, wq);
    }

    const marking = (grade.marking ?? {}) as MarkingShape;
    const awarded = marking.awardedMarks ?? grade.awardedMarks ?? 0;
    const total = marking.totalMarks ?? grade.maxMarks ?? 1;
    const ratio = total > 0 ? awarded / total : 0;

    items.push({
      questionNumber: qn,
      question: grade.prompt,
      marking: {
        awardedMarks: awarded,
        totalMarks: total,
        finalAnswerCorrect: marking.finalAnswerCorrect ?? ratio >= 0.85,
        markingRationale: marking.markingRationale ?? null,
        overallFeedback: marking.overallFeedback ?? null,
        improvementFocus: marking.improvementFocus ?? null,
        conceptualWeaknesses: marking.conceptualWeaknesses ?? [],
        evidence: marking.evidence ?? null,
        strengths: (marking as { strengths?: string[] }).strengths ?? [],
      },
      extracted: {
        studentAnswer: grade.extractedAnswer,
        studentWork: grade.studentWork,
        extractionConfidence: grade.confidence,
        hasStudentWork: !!(grade.studentWork?.trim() || grade.extractedAnswer?.trim()),
      },
    });

    markingSnapshots.push({
      questionNumber: qn,
      awardedMarks: awarded,
      totalMarks: total,
      performanceRatio: ratio,
      errorCodes: (marking.evidence?.misconceptions ?? [])
        .map((m) => m.errorCode)
        .filter(Boolean),
      bloomFromMarking: marking.evidence?.cognitive?.bloomLevel ?? null,
      promptPreview: grade.prompt.slice(0, 160),
    });
  }

  if (!items.length) {
    throw new Error(`Submission ${submissionId} has no question grades to replay.`);
  }

  console.log(`Replaying ${items.length} question(s) via HomeworkCaptureService.afterHomeworkGraded…`);

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  try {
    const capture = app.get(HomeworkCaptureService);
    await capture.afterHomeworkGraded({
      submissionId,
      studentId: submission.studentId,
      assignmentTitle: submission.assignment.title,
      classLevel,
      chapterLabel,
      gradeLevel: gradeLevel as never,
      items: items as never,
      questionByNumber,
      answerCopies: submission.answerCopies.map((c) => ({
        id: c.id,
        metadata: c.metadata,
      })),
    });

    const profileSvc = app.get(CognitiveProfileService);
    const profile = await profileSvc.getStudentCognitiveProfile(submission.studentId);

    const attempts = await prisma.attempt.findMany({
      where: { assignmentSubmissionId: submissionId },
      select: { id: true, problemId: true, isCorrect: true, performanceRatio: true },
    });
    const attemptIds = attempts.map((a) => a.id);

    const [seo, links, deltas, submissionReviews, conceptMastery, skillMastery, miscStates, strengthStates] =
      await Promise.all([
        prisma.studentEvidenceObservation.findMany({
          where: { attemptId: { in: attemptIds } },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.studentOntologyEvidenceLink.findMany({
          where: { submissionId },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.studentBucketDelta.findMany({
          where: { submissionId },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.ontologyTagReview.findMany({
          where: { submissionId },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.studentConceptMastery.findMany({
          where: { userId: submission.studentId },
          include: { concept: true },
        }),
        prisma.studentSkillMastery.findMany({
          where: { userId: submission.studentId },
          include: { skill: true },
        }),
        prisma.studentMisconceptionState.findMany({
          where: { userId: submission.studentId },
          include: { misconception: true },
        }),
        prisma.studentStrengthState.findMany({
          where: { userId: submission.studentId },
          include: { strength: true },
        }),
      ]);

    const conceptIdsFromSubmission = [
      ...new Set(
        [
          ...links.map((l) => l.conceptId).filter(Boolean),
          ...deltas
            .filter((d) => d.bucketType === 'CONCEPT')
            .map((d) => d.bucketId),
        ] as string[],
      ),
    ];

    const ontologyGraphGaps = await prisma.ontologyGraphGap.findMany({
      where: {
        OR: [
          { lastSubmissionId: submissionId },
          ...(conceptIdsFromSubmission.length
            ? [
                {
                  conceptId: { in: conceptIdsFromSubmission },
                  status: {
                    in: [
                      OntologyGraphGapStatus.OPEN,
                      OntologyGraphGapStatus.PROMOTED,
                    ],
                  },
                },
              ]
            : []),
        ],
      },
      orderBy: [{ occurrenceCount: 'desc' }, { updatedAt: 'desc' }],
      include: { concept: { select: { conceptCode: true, conceptName: true } } },
    });

    const gapReviewIds = ontologyGraphGaps
      .map((g) => g.reviewId)
      .filter((id): id is string => Boolean(id));
    const knownReviewIds = new Set(submissionReviews.map((r) => r.id));
    const missingGapReviewIds = gapReviewIds.filter((id) => !knownReviewIds.has(id));
    const gapReviews =
      missingGapReviewIds.length > 0
        ? await prisma.ontologyTagReview.findMany({
            where: { id: { in: missingGapReviewIds } },
            orderBy: { createdAt: 'asc' },
          })
        : [];
    const reviews = [...submissionReviews, ...gapReviews];

    const applied = links.filter((l) => l.applied).length;
    const needsReview = links.filter((l) => l.needsReview).length;

    const dump = {
      meta: {
        generatedAt: new Date().toISOString(),
        submissionId,
        studentId: submission.studentId,
        studentEmail: submission.student.email,
        studentName: submission.student.name,
        assignmentTitle: submission.assignment.title,
        chapterLabel,
        gradeLevel,
        classLevel,
        className: submission.assignment.classRoom?.name ?? null,
        questionCount: items.length,
        pipeline: {
          linksTotal: links.length,
          linksApplied: applied,
          linksNeedsReview: needsReview,
          deltas: deltas.length,
          seoRows: seo.length,
          pendingReviews: reviews.filter((r) => r.status === 'PENDING').length,
          graphGaps: ontologyGraphGaps.length,
        },
      },
      markingSnapshots,
      attempts,
      studentEvidenceObservations: seo,
      studentOntologyEvidenceLinks: links,
      studentBucketDeltas: deltas,
      ontologyTagReviews: reviews,
      ontologyGraphGaps: ontologyGraphGaps.map((g) => ({
        id: g.id,
        conceptId: g.conceptId,
        conceptCode: g.concept.conceptCode,
        conceptName: g.concept.conceptName,
        evidenceKind: g.evidenceKind,
        evidenceId: g.evidenceId,
        suggestedSkillId: g.suggestedSkillId,
        suggestedAction: g.suggestedAction,
        occurrenceCount: g.occurrenceCount,
        status: g.status,
        reviewId: g.reviewId,
        lastSubmissionId: g.lastSubmissionId,
        lastQuestionNumber: g.lastQuestionNumber,
        samplePrompt: g.samplePrompt,
        sampleRationale: g.sampleRationale,
        updatedAt: g.updatedAt,
      })),
      studentConceptMastery: conceptMastery.map((c) => ({
        conceptId: c.conceptId,
        conceptCode: c.concept.conceptCode,
        name: c.concept.conceptName,
        mastery: c.mastery,
        confidence: c.confidence,
        evidenceCount: c.evidenceCount,
        supportCount: c.supportCount,
        refuteCount: c.refuteCount,
        lastReason: c.lastReason,
        updatedAt: c.updatedAt,
      })),
      studentSkillMastery: skillMastery.map((s) => ({
        skillId: s.skillId,
        skillCode: s.skill.skillCode,
        name: s.skill.skillName,
        mastery: s.mastery,
        confidence: s.confidence,
        evidenceCount: s.evidenceCount,
        lastReason: s.lastReason,
      })),
      studentMisconceptionState: miscStates.map((m) => ({
        misconceptionId: m.misconceptionId,
        code: m.misconception.misconceptionCode,
        label: m.misconception.label,
        activation: m.activation,
        status: m.status,
        evidenceCount: m.evidenceCount,
      })),
      studentStrengthState: strengthStates.map((s) => ({
        strengthId: s.strengthId,
        code: s.strength.strengthCode,
        label: s.strength.label,
        activation: s.activation,
        evidenceCount: s.evidenceCount,
      })),
      cognitiveProfile: profile,
      reviewChecklist: [
        'Did chapter resolve (or class-wide pool)?',
        'Difficulty / Bloom look reasonable per question?',
        'Concept/skill/misc IDs match the question topic?',
        'Mastery step size matches hard vs easy expectations?',
        'UNKNOWN/review cases look like true no-good-bucket?',
        'Any OPEN/PROMOTED ontologyGraphGaps that need catalog wiring?',
      ],
    };

    fs.mkdirSync(OUT_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const outPath = path.join(OUT_DIR, `${submissionId}-${stamp}.json`);
    fs.writeFileSync(outPath, JSON.stringify(dump, null, 2));
    appendOntologyGapsCsv(
      path.join(OUT_DIR, 'ontology_gaps.csv'),
      dump.ontologyGraphGaps,
    );

    console.log('\n=== Summary ===');
    console.log(`Student: ${submission.student.email}`);
    console.log(`Chapter: ${chapterLabel ?? '(none)'}`);
    console.log(
      `Pipeline: seo=${seo.length} links=${links.length} (applied=${applied}, needsReview=${needsReview}) deltas=${deltas.length} reviews=${reviews.length} gaps=${ontologyGraphGaps.length}`,
    );
    console.log('Concept mastery:');
    for (const c of dump.studentConceptMastery) {
      console.log(
        `  ${c.conceptCode} ${c.name}: mastery=${c.mastery.toFixed(3)} conf=${c.confidence.toFixed(2)} n=${c.evidenceCount}`,
      );
    }
    if (deltas.length) {
      console.log('Recent deltas for this submission:');
      for (const d of deltas.slice(0, 20)) {
        console.log(
          `  ${d.bucketType} ${d.bucketId}: ${d.beforeValue.toFixed(3)} → ${d.afterValue.toFixed(3)} (${d.reasonCode}) | ${d.description}`,
        );
      }
    }
    console.log(`\nDump written to:\n  ${outPath}`);
  } finally {
    await app.close();
    await prisma.$disconnect();
  }
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
