import { ErrorCode } from '@prisma/client';
import { EVIDENCE_SCHEMA_VERSION, REASONING_DIMENSIONS } from '../../common/constants/evidence-dimensions.constants';
import {
  buildHomeworkEvidenceObservations,
  deriveBehavioralFromSubmission,
  mapMisconceptionsToErrorCodes,
  resolveErrorCodeFromMisconception,
  wrapHomeworkEvidenceEnvelope,
} from './homework-evidence.mapper';

describe('homework-evidence.mapper', () => {
  describe('resolveErrorCodeFromMisconception', () => {
    it('prefers explicit ErrorCode', () => {
      expect(resolveErrorCodeFromMisconception({ errorCode: 'SIGN' })).toBe(ErrorCode.SIGN);
    });

    it('maps area keywords to taxonomy', () => {
      expect(resolveErrorCodeFromMisconception({ area: 'variable isolation mistake' })).toBe(
        ErrorCode.ALG,
      );
      expect(resolveErrorCodeFromMisconception({ area: 'sign flip' })).toBe(ErrorCode.SIGN);
    });

    it('falls back on severity', () => {
      expect(resolveErrorCodeFromMisconception({ severity: 'major' })).toBe(ErrorCode.CON);
      expect(resolveErrorCodeFromMisconception({ severity: 'moderate' })).toBe(ErrorCode.LOGIC);
    });
  });

  describe('mapMisconceptionsToErrorCodes', () => {
    it('uses evidence misconceptions first', () => {
      const codes = mapMisconceptionsToErrorCodes(
        [{ errorCode: 'NOTATION', area: 'symbols', severity: 'minor' }],
        [{ area: 'concept', severity: 'major' }],
      );
      expect(codes).toEqual([ErrorCode.NOTATION]);
    });

    it('falls back to conceptualWeaknesses', () => {
      const codes = mapMisconceptionsToErrorCodes(undefined, [
        { area: 'conceptual gap', severity: 'major' },
      ]);
      expect(codes).toContain(ErrorCode.CON);
    });
  });

  describe('deriveBehavioralFromSubmission', () => {
    it('computes late submission delay', () => {
      const dueAt = new Date('2026-07-01T10:00:00Z');
      const submittedAt = new Date('2026-07-01T14:00:00Z');
      const b = deriveBehavioralFromSubmission({
        dueAt,
        submittedAt,
        resubmitCount: 0,
        currentPerformanceRatio: 0.5,
        currentErrorCodes: [],
      });
      expect(b.submittedBeforeDeadline).toBe(false);
      expect(b.submissionDelayHours).toBe(4);
    });

    it('flags returned then resubmitted', () => {
      const b = deriveBehavioralFromSubmission({
        resubmitCount: 2,
        reopenedAfterReturn: true,
        currentPerformanceRatio: 0.9,
        currentErrorCodes: [],
      });
      expect(b.returnedThenResubmitted).toBe(true);
      expect(b.resubmitCount).toBe(2);
    });

    it('detects repeated errors vs prior', () => {
      const again = deriveBehavioralFromSubmission({
        priorErrorCodes: ['CON', 'CALC'],
        currentErrorCodes: ['CON'],
        priorPerformanceRatio: 0.4,
        currentPerformanceRatio: 0.8,
      });
      expect(again.errorRepeated).toBe(true);
      expect(again.improvementVsPrior).toBe('improved');
    });
  });

  describe('buildHomeworkEvidenceObservations', () => {
    it('emits all families and required reasoning dimensions', () => {
      const rows = buildHomeworkEvidenceObservations({
        marking: {
          awardedMarks: 2,
          totalMarks: 4,
          finalAnswerCorrect: false,
          overallFeedback: 'Partial',
          markingRationale: 'Calculation slip after correct setup',
          strengths: ['Set up equation'],
          conceptualWeaknesses: [
            {
              area: 'arithmetic',
              description: 'Sign error in last step',
              severity: 'minor',
              evidence: 'x = -3',
            },
          ],
          improvementFocus: 'Check signs when moving terms',
          evidence: {
            process: {
              stepCount: 4,
              missingSteps: ['verification'],
              stepSequenceCorrect: true,
              isComplete: true,
              hasStudentWork: true,
            },
            dimensions: REASONING_DIMENSIONS.map((dimension) => ({
              dimension,
              value: dimension === 'computation_accuracy' ? 'incorrect' : 'partial',
              confidence: 0.8,
              evidence: 'shown in work',
              score: 0.5,
            })),
            misconceptions: [
              {
                errorCode: 'SIGN',
                area: 'sign',
                description: 'sign flip',
                severity: 'minor',
                evidence: 'x=-3',
              },
            ],
            cognitive: {
              bloomLevel: 'APPLY',
              conceptualUnderstanding: 'medium',
              proceduralUnderstanding: 'medium',
              strategyUsed: 'isolate_variable',
              errorRecovery: 'none',
            },
            presentation: {
              neatnessScore: 0.7,
              notationCorrect: true,
              stepSeparation: 'clear',
              overallPresentationScore: 0.75,
              confidence: 0.7,
            },
            confidences: { ocr: 0.9, llm: 0.85, overall: 0.85 },
            provenance: {
              extractedBy: 'corrector',
              extractionModelVersion: 'universal-cognition@1',
              promptVersion: 'corrector-evidence@1',
            },
          },
        },
        extractionConfidence: 0.9,
        performanceRatio: 0.5,
        hasStudentWork: true,
        chapterLabel: 'Linear Equations',
        conceptLabel: 'Variable Isolation',
        behavioral: {
          submittedBeforeDeadline: true,
          submissionDelayHours: -2,
          resubmitCount: 0,
          returnedThenResubmitted: false,
          improvementVsPrior: null,
          errorRepeated: false,
          similarErrorAsPrior: false,
          needsRemediation: true,
        },
      });

      const families = new Set(rows.map((r) => r.family));
      expect(families.has('metadata')).toBe(true);
      expect(families.has('performance')).toBe(true);
      expect(families.has('process')).toBe(true);
      expect(families.has('reasoning')).toBe(true);
      expect(families.has('misconception')).toBe(true);
      expect(families.has('cognitive')).toBe(true);
      expect(families.has('presentation')).toBe(true);
      expect(families.has('behavioral')).toBe(true);
      expect(families.has('ai_confidence')).toBe(true);
      expect(families.has('provenance')).toBe(true);
      expect(families.has('future_signal')).toBe(true);

      for (const dim of REASONING_DIMENSIONS) {
        expect(rows.some((r) => r.family === 'reasoning' && r.dimension === dim)).toBe(true);
      }

      expect(rows.length).toBeGreaterThanOrEqual(30);
    });

    it('fills unknown reasoning dims when evidence block is missing', () => {
      const rows = buildHomeworkEvidenceObservations({
        marking: {
          awardedMarks: 0,
          totalMarks: 2,
          conceptualWeaknesses: [],
        },
        performanceRatio: 0,
        hasStudentWork: false,
        behavioral: {
          submittedBeforeDeadline: null,
          submissionDelayHours: null,
          resubmitCount: 0,
          returnedThenResubmitted: false,
          improvementVsPrior: null,
          errorRepeated: false,
          similarErrorAsPrior: false,
          needsRemediation: true,
        },
      });
      const reasoning = rows.filter((r) => r.family === 'reasoning');
      expect(reasoning).toHaveLength(REASONING_DIMENSIONS.length);
      expect(reasoning.every((r) => r.value === 'unknown')).toBe(true);
    });
  });

  describe('wrapHomeworkEvidenceEnvelope', () => {
    it('stamps homework-evidence@2', () => {
      const envelope = wrapHomeworkEvidenceEnvelope({ awardedMarks: 1 });
      expect(envelope.schemaVersion).toBe(EVIDENCE_SCHEMA_VERSION);
      expect(envelope.awardedMarks).toBe(1);
    });
  });
});
