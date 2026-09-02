import { Test } from '@nestjs/testing';
import {
  HINGLISH_UNAVAILABLE_WARNING,
  HinglishFeedbackService,
  hashEnglishFeedback,
  overlayHinglishOnReport,
} from './hinglish-feedback.service';
import { SarvamChatClient } from './sarvam-chat.client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { StudentGradingReport } from './grading-summary.builder';

const ENGLISH_FEEDBACK =
  'You used the right related-rates method and differentiated correctly. You stopped with \\(dA/dt=32x\\) and did not substitute x=12 to get the numerical answer \\(83\\text{ cm}^2/\\text{s}\\). Also fix a small notation slip where dxdt was written as dudt.';

const HINGLISH_FEEDBACK =
  'Tumne right related-rates method use kiya aur differentiation bhi sahi ki. Lekin tum yahan ruk gaye jahan \\(dA/dt=32x\\) likha tha, aur numerical answer \\(83\\text{ cm}^2/\\text{s}\\) nikalne ke liye x=12 substitute nahi kiya. Ek choti si notation slip bhi fix kar lena jahan dxdt ko dudt likh diya gaya tha.';

const HINGLISH_WEAKNESSES = [
  {
    description: 'x=12 substitute nahi kiya \\(dA/dt=32x\\) mein.',
    evidence: 'Kaam \\(dA/dt=32x\\) par ruk gaya.',
    remediation: '\\(x=12\\) daal ke \\(83\\text{ cm}^2/\\text{s}\\) nikaalo.',
  },
];

function hinglishJson(questionNumber: string): string {
  return JSON.stringify({
    items: [
      {
        questionNumber,
        feedback: HINGLISH_FEEDBACK,
        conceptualWeaknesses: HINGLISH_WEAKNESSES,
      },
    ],
  });
}

function makeMultiReport(count: number): StudentGradingReport {
  const base = makeReport();
  return {
    ...base,
    items: Array.from({ length: count }, (_, index) => ({
      ...base.items[0],
      questionNumber: String(index + 1),
    })),
  };
}

function gradesFor(report: StudentGradingReport) {
  return report.items.map((item, index) => ({
    id: `g-${index + 1}`,
    questionNumber: item.questionNumber,
    marking: { overallFeedback: item.feedback },
  }));
}

function makeReport(overrides?: Partial<StudentGradingReport['items'][number]>): StudentGradingReport {
  return {
    scoreEarned: 6,
    scorePossible: 8,
    scorePercent: 75,
    letterBand: 'B',
    verdict: 'Good attempt.',
    improvementFocus: 'Finish the numerical value.',
    items: [
      {
        questionNumber: '1',
        awardedMarks: 6,
        maxMarks: 8,
        feedback: ENGLISH_FEEDBACK,
        strengths: ['Used related-rates'],
        markingRationale: 'Method correct, numerical missing.',
        conceptualWeaknesses: [
          {
            area: 'related rates',
            severity: 'moderate',
            description: 'Did not substitute \\(x=12\\) into \\(dA/dt=32x\\).',
            evidence: 'Work stopped at \\(dA/dt=32x\\).',
            remediation: 'Plug in \\(x=12\\) to get \\(83\\text{ cm}^2/\\text{s}\\).',
          },
        ],
        ...overrides,
      },
    ],
  };
}

describe('overlayHinglishOnReport', () => {
  it('overlays only feedback and what-to-improve text', () => {
    const report = makeReport();
    const overlaid = overlayHinglishOnReport(
      report,
      new Map([
        [
          '1',
          {
            overallFeedback: HINGLISH_FEEDBACK,
            conceptualWeaknesses: [
              {
                description: 'x=12 substitute nahi kiya \\(dA/dt=32x\\) mein.',
                evidence: 'Kaam \\(dA/dt=32x\\) par ruk gaya.',
                remediation: '\\(x=12\\) daal ke \\(83\\text{ cm}^2/\\text{s}\\) nikaalo.',
              },
            ],
          },
        ],
      ]),
    );

    expect(overlaid.items[0].feedback).toBe(HINGLISH_FEEDBACK);
    expect(overlaid.items[0].strengths).toEqual(['Used related-rates']);
    expect(overlaid.items[0].markingRationale).toBe('Method correct, numerical missing.');
    expect(overlaid.verdict).toBe('Good attempt.');
    expect(overlaid.items[0].conceptualWeaknesses?.[0].area).toBe('related rates');
    expect(overlaid.items[0].conceptualWeaknesses?.[0].severity).toBe('moderate');
    expect(overlaid.items[0].conceptualWeaknesses?.[0].description).toContain('substitute nahi');
  });
});

describe('HinglishFeedbackService', () => {
  const complete = jest.fn();
  const update = jest.fn().mockResolvedValue({});
  const prisma = {
    assignmentQuestionGrade: { update },
  } as unknown as PrismaService;
  const sarvam = {
    isConfigured: () => true,
    model: () => 'sarvam-105b-conversations',
    complete,
  } as unknown as SarvamChatClient;

  let service: HinglishFeedbackService;

  beforeEach(async () => {
    complete.mockReset();
    update.mockClear();
    const moduleRef = await Test.createTestingModule({
      providers: [
        HinglishFeedbackService,
        { provide: PrismaService, useValue: prisma },
        { provide: SarvamChatClient, useValue: sarvam },
      ],
    }).compile();
    service = moduleRef.get(HinglishFeedbackService);
  });

  it('uses cache on hash hit and does not call Sarvam', async () => {
    const report = makeReport();
    const hash = hashEnglishFeedback(ENGLISH_FEEDBACK, report.items[0].conceptualWeaknesses ?? []);
    const result = await service.applyToReport({
      submissionId: 'sub-1',
      report,
      grades: [
        {
          id: 'g-1',
          questionNumber: '1',
          marking: {
            overallFeedback: ENGLISH_FEEDBACK,
            localized: {
              hinglish: {
                sourceHash: hash,
                overallFeedback: HINGLISH_FEEDBACK,
                conceptualWeaknesses: [
                  {
                    description: 'x=12 substitute nahi kiya \\(dA/dt=32x\\) mein.',
                    evidence: 'Kaam \\(dA/dt=32x\\) par ruk gaya.',
                    remediation: '\\(x=12\\) daal ke \\(83\\text{ cm}^2/\\text{s}\\) nikaalo.',
                  },
                ],
              },
            },
          },
        },
      ],
    });

    expect(complete).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(result.style).toBe('hinglish');
    expect(result.report.items[0].feedback).toBe(HINGLISH_FEEDBACK);
  });

  it('regenerates after English text changes (hash miss)', async () => {
    complete.mockResolvedValue(
      JSON.stringify({
        items: [
          {
            questionNumber: '1',
            feedback: HINGLISH_FEEDBACK,
            conceptualWeaknesses: [
              {
                description: 'x=12 substitute nahi kiya \\(dA/dt=32x\\) mein.',
                evidence: 'Kaam \\(dA/dt=32x\\) par ruk gaya.',
                remediation: '\\(x=12\\) daal ke \\(83\\text{ cm}^2/\\text{s}\\) nikaalo.',
              },
            ],
          },
        ],
      }),
    );
    const report = makeReport();
    await service.applyToReport({
      submissionId: 'sub-2',
      report,
      grades: [
        {
          id: 'g-1',
          questionNumber: '1',
          marking: {
            overallFeedback: ENGLISH_FEEDBACK,
            localized: {
              hinglish: {
                sourceHash: 'stale-hash',
                overallFeedback: 'old hinglish',
                conceptualWeaknesses: [],
              },
            },
          },
        },
      ],
    });

    expect(complete).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    const persisted = update.mock.calls[0][0].data.marking.localized.hinglish;
    expect(persisted.overallFeedback).toBe(HINGLISH_FEEDBACK);
    expect(persisted.sourceHash).toBe(
      hashEnglishFeedback(ENGLISH_FEEDBACK, report.items[0].conceptualWeaknesses ?? []),
    );
  });

  it('returns English without calling Sarvam when not configured', async () => {
    const unconfigured = {
      isConfigured: () => false,
      model: () => 'sarvam-105b-conversations',
      complete,
    } as unknown as SarvamChatClient;
    const moduleRef = await Test.createTestingModule({
      providers: [
        HinglishFeedbackService,
        { provide: PrismaService, useValue: prisma },
        { provide: SarvamChatClient, useValue: unconfigured },
      ],
    }).compile();
    const disabled = moduleRef.get(HinglishFeedbackService);
    const result = await disabled.applyToReport({
      submissionId: 'sub-unconfigured',
      report: makeReport(),
      grades: [{ id: 'g-1', questionNumber: '1', marking: { overallFeedback: ENGLISH_FEEDBACK } }],
    });
    expect(disabled.isAvailable()).toBe(false);
    expect(complete).not.toHaveBeenCalled();
    expect(result.style).toBe('en');
    expect(result.warning).toBeUndefined();
    expect(result.report.items[0].feedback).toBe(ENGLISH_FEEDBACK);
  });

  it('fail-opens to English when Sarvam throws', async () => {
    complete.mockRejectedValue(new Error('timeout'));
    const result = await service.applyToReport({
      submissionId: 'sub-3',
      report: makeReport(),
      grades: [{ id: 'g-1', questionNumber: '1', marking: { overallFeedback: ENGLISH_FEEDBACK } }],
    });

    expect(result.style).toBe('en');
    expect(result.warning).toBe(HINGLISH_UNAVAILABLE_WARNING);
    expect(result.error).toBe('sarvam_timeout');
    expect(result.report.items[0].feedback).toBe(ENGLISH_FEEDBACK);
    expect(update).not.toHaveBeenCalled();
  });

  it('does not cache a rewrite that drops math spans', async () => {
    complete.mockResolvedValue(
      JSON.stringify({
        items: [
          {
            questionNumber: '1',
            feedback: 'Tumne method use kiya. Numerical nahi nikala.',
            conceptualWeaknesses: [
              {
                description: 'Substitute nahi kiya.',
                evidence: 'Kaam ruk gaya.',
                remediation: 'Plug in x.',
              },
            ],
          },
        ],
      }),
    );

    const result = await service.applyToReport({
      submissionId: 'sub-4',
      report: makeReport(),
      grades: [{ id: 'g-1', questionNumber: '1', marking: { overallFeedback: ENGLISH_FEEDBACK } }],
    });

    expect(result.style).toBe('en');
    expect(result.report.items[0].feedback).toBe(ENGLISH_FEEDBACK);
    expect(result.error).toBe('math_restore_failed');
    expect(update).not.toHaveBeenCalled();
  });

  it('restores undelimited formulas then caches identical KaTeX spans', async () => {
    complete.mockResolvedValue(
      JSON.stringify({
        items: [
          {
            questionNumber: '1',
            feedback:
              'Tumne right related-rates method use kiya. Tum dA/dt=32x par ruk gaye aur 83\\text{ cm}^2/\\text{s} nahi nikala.',
            conceptualWeaknesses: [
              {
                description: 'Did not substitute x=12 into dA/dt=32x.',
                evidence: 'Work stopped at dA/dt=32x.',
                remediation: 'Plug in x=12 to get 83\\text{ cm}^2/\\text{s}.',
              },
            ],
          },
        ],
      }),
    );

    const result = await service.applyToReport({
      submissionId: 'sub-5',
      report: makeReport(),
      grades: [{ id: 'g-1', questionNumber: '1', marking: { overallFeedback: ENGLISH_FEEDBACK } }],
    });

    expect(result.style).toBe('hinglish');
    expect(result.report.items[0].feedback).toContain('\\(dA/dt=32x\\)');
    expect(result.report.items[0].feedback).toContain('\\(83\\text{ cm}^2/\\text{s}\\)');
    expect(update).toHaveBeenCalledTimes(1);
    const persisted = update.mock.calls[0][0].data.marking.localized.hinglish.overallFeedback as string;
    expect(persisted).toContain('\\(dA/dt=32x\\)');
  });

  it('rewrites each uncached question in its own Sarvam call and caches both', async () => {
    complete.mockImplementation(async (messages: Array<{ content: string }>) => {
      const user = messages[1]?.content ?? '';
      const questionNumber = user.includes('"questionNumber":"2"') ? '2' : '1';
      return hinglishJson(questionNumber);
    });
    const report = makeMultiReport(2);
    const result = await service.applyToReport({
      submissionId: 'sub-chunk-all',
      report,
      grades: gradesFor(report),
    });

    expect(complete).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(2);
    expect(result.style).toBe('hinglish');
    expect(result.warning).toBeUndefined();
    expect(result.report.items[0].feedback).toBe(HINGLISH_FEEDBACK);
    expect(result.report.items[1].feedback).toBe(HINGLISH_FEEDBACK);
  });

  it('keeps partial Hinglish when one batch times out and the next succeeds', async () => {
    complete
      .mockRejectedValueOnce(new Error('Sarvam chat timed out after 90000ms'))
      .mockResolvedValueOnce(hinglishJson('2'));
    const report = makeMultiReport(2);
    const result = await service.applyToReport({
      submissionId: 'sub-chunk-partial',
      report,
      grades: gradesFor(report),
    });

    expect(complete).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(1);
    expect(result.style).toBe('hinglish');
    expect(result.warning).toBeUndefined();
    expect(result.error).toBeUndefined();
    expect(result.report.items[0].feedback).toBe(ENGLISH_FEEDBACK);
    expect(result.report.items[1].feedback).toBe(HINGLISH_FEEDBACK);
  });

  it('returns English with a timeout reason when every batch times out', async () => {
    complete.mockRejectedValue(new Error('Sarvam chat timed out after 90000ms'));
    const report = makeMultiReport(2);
    const result = await service.applyToReport({
      submissionId: 'sub-chunk-all-timeout',
      report,
      grades: gradesFor(report),
    });

    expect(complete).toHaveBeenCalledTimes(2);
    expect(result.style).toBe('en');
    expect(result.warning).toBe(HINGLISH_UNAVAILABLE_WARNING);
    expect(result.error).toBe('sarvam_timeout');
    expect(result.report.items[0].feedback).toBe(ENGLISH_FEEDBACK);
    expect(result.report.items[1].feedback).toBe(ENGLISH_FEEDBACK);
    expect(update).not.toHaveBeenCalled();
  });
});
