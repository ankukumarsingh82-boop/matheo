import {
  capByParentQuestionNumber,
  isBareParentLabel,
  isCaseStudySubpartLabel,
  mergeCaseStudySubparts,
  normalizeUnsplitCaseStudies,
  parentQuestionNumberOf,
  propagateCaseStudyPassages,
  restoreDroppedParents,
  shapeCaseStudyQuestions,
  WorksheetExtractService,
} from './worksheet-extract.service';
import type { ExtractedWorksheetQuestion } from './worksheet-section-builder';
import { ConfigService } from '@nestjs/config';

type Item = { originalQuestionNumber?: string; questionNumber?: string; body?: string };

function q(originalQuestionNumber: string, questionNumber?: string): Item {
  return { originalQuestionNumber, questionNumber: questionNumber ?? originalQuestionNumber };
}

function casePart(
  label: string,
  body: string,
  passage: string,
  extras?: Partial<ExtractedWorksheetQuestion>,
): ExtractedWorksheetQuestion {
  return {
    id: `id-${label}`,
    body,
    questionType: 'short_answer',
    originalQuestionNumber: label,
    questionNumber: label,
    passage,
    ...extras,
  };
}

describe('parentQuestionNumberOf', () => {
  it('extracts leading digits from subpart labels', () => {
    expect(parentQuestionNumberOf(q('36(ii)'))).toBe('36');
    expect(parentQuestionNumberOf(q('37(i)'))).toBe('37');
    expect(parentQuestionNumberOf(q('5'))).toBe('5');
  });

  it('falls back to questionNumber when originalQuestionNumber missing', () => {
    expect(parentQuestionNumberOf({ questionNumber: '12(a)' })).toBe('12');
  });

  it('returns raw value when no leading digits', () => {
    expect(parentQuestionNumberOf({ originalQuestionNumber: 'A1' })).toBe('A1');
  });
});

describe('isCaseStudySubpartLabel', () => {
  it('detects common board subpart forms', () => {
    expect(isCaseStudySubpartLabel('38(i)')).toBe(true);
    expect(isCaseStudySubpartLabel('38 (ii)')).toBe(true);
    expect(isCaseStudySubpartLabel('38.i')).toBe(true);
    expect(isCaseStudySubpartLabel('38')).toBe(false);
    expect(isCaseStudySubpartLabel('21.(A)')).toBe(false);
    expect(isBareParentLabel('38')).toBe(true);
    expect(isBareParentLabel('38(i)')).toBe(false);
  });
});

describe('mergeCaseStudySubparts', () => {
  it('merges consecutive case-study subparts into one KB-shaped question', () => {
    const passage = 'India Gate is 42 m high. Shreya is 1 m tall.';
    const merged = mergeCaseStudySubparts([
      casePart('37', 'Ordinary short answer', ''),
      casePart('38(i)', 'Find the angle of elevation.', passage, {
        diagrams: [{ label: 'Fig', diagramImageUrl: 'https://example.com/gate.png' }],
        marks: 2,
      }),
      casePart('38(ii)', 'How far is she standing?', passage, { marks: 2 }),
      casePart('38(iii)', 'Find the distance walked.', passage, { marks: 1 }),
      casePart('39', 'Another question', ''),
    ]);

    expect(merged).toHaveLength(3);
    expect(merged[0].originalQuestionNumber).toBe('37');
    expect(merged[1].questionType).toBe('case_study');
    expect(merged[1].originalQuestionNumber).toBe('38');
    expect(merged[1].passage).toBe(passage);
    expect(merged[1].body).not.toBe(passage);
    expect(merged[1].subQuestions).toHaveLength(3);
    expect(merged[1].subQuestions?.[0].questionNumber).toBe('(i)');
    expect(merged[1].marks).toBe(5);
    expect(merged[1].diagrams?.[0]?.diagramImageUrl).toContain('gate.png');
    expect(merged[1].orBranches).toBeUndefined();
    expect(merged[2].originalQuestionNumber).toBe('39');
  });

  it('does not set body equal to the shared bag-of-cards passage', () => {
    const passage =
      'A bag contains cards which are numbered from 5 to 100 such that each card bears a different number. A card is drawn at random. Find the probability that number on the card is';
    const merged = mergeCaseStudySubparts([
      casePart('22(i)', 'a perfect square', passage, { marks: 1 }),
      casePart('22(ii)', 'a 2-digit number', passage, { marks: 1 }),
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0].passage).toBe(passage);
    expect(merged[0].body).not.toBe(passage);
    expect(merged[0].body.trim()).not.toBe(passage.trim());
  });

  it('dedupes diagrams that share one assetId across case-study subparts', () => {
    const passage = 'India Gate is 42 m high. Shreya is 1 m tall.';
    const shared = {
      label: 'Fig. 1',
      assetId: 'FIG_3',
      diagramImageUrl: 'https://example.com/gate.png',
    };
    const merged = mergeCaseStudySubparts([
      casePart('38(i)', 'Find the angle of elevation.', passage, {
        diagrams: [shared],
        diagramImageUrls: [shared.diagramImageUrl],
        marks: 2,
      }),
      casePart('38(ii)', 'How far is she standing?', passage, {
        diagrams: [shared],
        diagramImageUrls: [shared.diagramImageUrl],
        marks: 2,
      }),
      casePart('38(iii)', 'Find the distance walked.', passage, {
        diagrams: [shared],
        diagramImageUrls: [shared.diagramImageUrl],
        marks: 1,
      }),
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0].diagrams).toHaveLength(1);
    expect(merged[0].diagrams?.[0]?.assetId).toBe('FIG_3');
    expect(merged[0].diagramImageUrls).toEqual(['https://example.com/gate.png']);
  });

  it('includes OR third part and serializes branches into subpart body', () => {
    const passage = 'India Gate is 42 m high. Shreya is 1 m tall.';
    const merged = mergeCaseStudySubparts([
      casePart('38(i)', 'Find the angle of elevation.', passage, { marks: 2 }),
      casePart('38(ii)', 'How far is she standing?', passage, { marks: 2 }),
      casePart('38', 'OR part stem', passage, {
        marks: 1,
        orBranches: [
          { label: 'A', text: 'moves back from 45 to 30' },
          { label: 'B', text: 'find angle at 41/sqrt(3)' },
        ],
      }),
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0].questionType).toBe('case_study');
    expect(merged[0].subQuestions).toHaveLength(3);
    expect(merged[0].orBranches).toBeUndefined();
    const third = merged[0].subQuestions![2].body;
    expect(third).toContain('(A) moves back from 45 to 30');
    expect(third).toContain('OR');
    expect(third).toContain('(B) find angle at 41/sqrt(3)');
  });

  it('does not merge top-level OR-choice questions without passage', () => {
    const items = [
      casePart('21', 'AP choice', '', {
        orBranches: [
          { label: 'A', text: 'sum of last 10' },
          { label: 'B', text: 'middle term' },
        ],
      }),
    ];
    expect(mergeCaseStudySubparts(items)).toHaveLength(1);
    expect(mergeCaseStudySubparts(items)[0].orBranches).toHaveLength(2);
  });
});

describe('propagateCaseStudyPassages', () => {
  it('copies passage from first sibling so merge can see the full group', () => {
    const passage = 'Shared India Gate passage about height and Shreya.';
    const propagated = propagateCaseStudyPassages([
      casePart('38(i)', 'Angle of elevation?', passage),
      casePart('38(ii)', 'How far?', ''),
      casePart('38', 'OR stem', '', {
        orBranches: [
          { label: 'A', text: 'branch a' },
          { label: 'B', text: 'branch b' },
        ],
      }),
    ]);
    expect(propagated.every((item) => item.passage === passage)).toBe(true);

    const merged = mergeCaseStudySubparts(propagated);
    expect(merged).toHaveLength(1);
    expect(merged[0].subQuestions).toHaveLength(3);
  });
});

describe('normalizeUnsplitCaseStudies', () => {
  it('nests bare-parent body with (i)(ii)(iii) into case_study subQuestions', () => {
    const passage =
      'India Gate, located at Rajpath in New Delhi, is a famous war memorial which stands at 42 m.';
    const body =
      '(i) What is the angle of elevation from Shreya\'s eye?\n' +
      '(ii) If the angle is 60°, how far is she standing?\n' +
      '(iii) (A) She moves back from 45° to 30°. Find the distance.\n' +
      'OR\n' +
      '(B) Find the angle at 41/√3 m.';
    const normalized = normalizeUnsplitCaseStudies([
      casePart('38', body, passage),
    ]);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].questionType).toBe('case_study');
    expect(normalized[0].originalQuestionNumber).toBe('38');
    expect(normalized[0].subQuestions).toHaveLength(3);
    expect(normalized[0].subQuestions?.[0].questionNumber).toBe('(i)');
    expect(normalized[0].subQuestions?.[2].body).toContain('OR');
    expect(normalized[0].passage).toBe(passage);
    expect(normalized[0].body).not.toBe(passage);
  });

  it('extracts the directive as body and keeps the sports-day passage distinct', () => {
    const body =
      'In order to organise, Annual Sports Day, a school prepared an eight lane running track with an integrated football field inside the track area as shown below. The length of innermost lane of the track is 400 m and each subsequent lane is 7.6 m longer than the preceding lane. Based on given information, answer the following questions, using concept of Arithmetic Progression. (i) What is the length of the 6th lane? (ii) How long is the 8th lane than that of 4th lane? (iii) (a) While practicing for a race a student took one round of the 3rd lane. Find the distance covered. OR (b) A student took one round each in lane 4 to lane 8. Find the total distance covered.';
    const normalized = normalizeUnsplitCaseStudies([
      {
        id: 'id-36',
        body,
        questionType: 'case_study',
        originalQuestionNumber: '36',
        questionNumber: '36',
      },
    ]);

    expect(normalized).toHaveLength(1);
    expect(normalized[0].subQuestions?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(normalized[0].passage).toBeTruthy();
    expect(normalized[0].passage).toContain('eight lane running track');
    expect(normalized[0].passage).not.toMatch(/^\(i\)/i);
    expect(normalized[0].body).not.toBe(normalized[0].passage);
    expect(normalized[0].body.toLowerCase()).toMatch(
      /based on given information|^\s*$/,
    );
  });

  it('leaves top-level OR with roman markers in a branch unchanged', () => {
    const preamble =
      'A horse, a cow and a goat are tied, each by ropes of lengths that form a long setup.';
    const body =
      `${preamble}\n` +
      '(A) Find (i) the area of grazing and (ii) the area left ungrazed.\n' +
      'OR\n' +
      '(B) Find the area of the major segment.';
    const input = casePart('24', body, '', {
      orBranches: [
        { label: 'A', text: 'Find (i) the area of grazing and (ii) the area left ungrazed.' },
        { label: 'B', text: 'Find the area of the major segment.' },
      ],
    });
    const normalized = normalizeUnsplitCaseStudies([input]);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].questionType).toBe('short_answer');
    expect(normalized[0].orBranches).toHaveLength(2);
    expect(normalized[0].subQuestions).toBeUndefined();
  });
});

describe('restoreDroppedParents', () => {
  it('re-inserts a missing OR parent between neighbors with orBranches intact', () => {
    const q23 = casePart('23', 'Medians proof', '');
    const q24 = casePart('24', 'Grazing OR major segment', '', {
      orBranches: [
        { label: 'A', text: 'horse cow goat grazing areas' },
        { label: 'B', text: 'major segment area' },
      ],
    });
    const q25 = casePart('25', 'Circumscribe a circle', '');
    const shaped = [q23, q25];
    const restored = restoreDroppedParents([q23, q24, q25], shaped);
    expect(restored.map((item) => item.originalQuestionNumber)).toEqual([
      '23',
      '24',
      '25',
    ]);
    expect(restored[1].orBranches).toHaveLength(2);
    expect(restored[1].orBranches?.[0].text).toContain('grazing');
  });

  it('does not duplicate a merged case-study parent', () => {
    const passage = 'India Gate is 42 m high. Shreya is 1 m tall.';
    const mapped = [
      casePart('38(i)', 'Find the angle of elevation.', passage, { marks: 2 }),
      casePart('38(ii)', 'How far is she standing?', passage, { marks: 2 }),
      casePart('38', 'OR stem', passage, {
        marks: 1,
        orBranches: [
          { label: 'A', text: 'moves back' },
          { label: 'B', text: 'find angle' },
        ],
      }),
    ];
    const shaped = shapeCaseStudyQuestions(mapped);
    expect(shaped).toHaveLength(1);
    expect(shaped[0].originalQuestionNumber).toBe('38');
    const restored = restoreDroppedParents(mapped, shaped);
    expect(restored).toHaveLength(1);
    expect(restored[0].originalQuestionNumber).toBe('38');
    expect(restored[0].subQuestions).toHaveLength(3);
  });
});

describe('mapCorrectorSetupToExtractedQuestions OR typing', () => {
  it('keeps top-level OR as non-mcq with orBranches through full map+shape', () => {
    const service = new WorksheetExtractService(new ConfigService({}));
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      questions: [
        {
          questionNumber: '23',
          originalQuestionNumber: '23',
          question: 'If AP and DQ are medians prove AB/DE = AP/DQ.',
        },
        {
          questionNumber: '24',
          originalQuestionNumber: '24',
          question:
            '(A) A horse, a cow and a goat are tied, each by ropes of length 7m. Find the area.\nOR\n(B) Find the area of the major segment of a circle of radius 7 cm.',
          orBranches: [
            { label: 'A', text: 'A horse, a cow and a goat are tied, each by ropes of length 7m. Find the area.' },
            { label: 'B', text: 'Find the area of the major segment of a circle of radius 7 cm.' },
          ],
        },
        {
          questionNumber: '25',
          originalQuestionNumber: '25',
          question: 'A triangle ABC is drawn to circumscribe a circle of radius 4 cm.',
        },
      ],
    } as never);

    expect(mapped.map((item) => item.originalQuestionNumber)).toEqual([
      '23',
      '24',
      '25',
    ]);
    const q24 = mapped[1];
    expect(q24.orBranches).toHaveLength(2);
    expect(q24.questionType).not.toBe('mcq');
    expect(q24.questionType).not.toBe('case_study');
  });

  it('hard-blocks MCQ conversion when orBranches are present on a collapsed (a)/OR/(b) body', () => {
    const q23Body =
      '(a) Solve the following pair of equations algebraically : 101x + 102y = 304 102x + 101y = 305 OR (b) In a pair of supplementary angles, the greater angle exceeds the smaller by 50°. Express the given situation as a system of linear equations in two variables and hence obtain the measure of each angle.';
    const service = new WorksheetExtractService(new ConfigService({}));
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      questions: [
        {
          questionNumber: '23',
          originalQuestionNumber: '23',
          question: q23Body,
          orBranches: [
            {
              label: 'A',
              text: 'Solve the following pair of equations algebraically : 101x + 102y = 304 102x + 101y = 305',
            },
            {
              label: 'B',
              text: 'In a pair of supplementary angles, the greater angle exceeds the smaller by 50°. Express the given situation as a system of linear equations in two variables and hence obtain the measure of each angle.',
            },
          ],
        },
      ],
    } as never);

    expect(mapped).toHaveLength(1);
    expect(mapped[0].options).toBeUndefined();
    expect(mapped[0].questionType).not.toBe('mcq');
    expect(mapped[0].orBranches).toHaveLength(2);
  });

  it('keeps recovered Q11 tally sub-questions instead of dropping them as an exam header', () => {
    const service = new WorksheetExtractService(new ConfigService({}));
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      questions: [
        {
          questionNumber: '10',
          originalQuestionNumber: '10',
          question:
            'The number of books borrowed from a library on five days is:\nDay Monday Tuesday Wednesday Thursday Friday\nBooks 6 10 4 8 12\na) On which day were the most books borrowed?\nb) On which day were the least books borrowed?\nc) How many books were borrowed on Monday and Thursday together?',
        },
        {
          questionNumber: '11',
          originalQuestionNumber: '11',
          question: [
            'A teacher asked 20 students how they come to school. The data is:',
            'Bus – 8, Bicycle – 5, Walking – 4, Car – 3',
            'a) Complete the tally table below:',
            'Mode of Transport Tally Marks Number of Students',
            'b) Which mode is used by the greatest number of students?',
            'c) Which mode is used by the least number of students?',
            'd) Suggest one suitable scale for a bar graph of this data (example: 1 unit = ______ students).',
          ].join('\n'),
          confidence: 0.75,
          validationIssues: ['Recovered from OCR after missing in initial extract'],
        },
      ],
    } as never);

    expect(mapped.map((item) => item.originalQuestionNumber)).toEqual(['10', '11']);
    const q11 = mapped[1];
    expect(q11.questionType).not.toBe('mcq');
    expect(q11.body).toContain('Complete the tally table');
    expect(q11.body).toContain('greatest number of students?');
    expect(q11.body.toLowerCase()).toContain('come to school');
  });
});

describe('shapeCaseStudyQuestions', () => {
  it('end-to-end: passage only on first + OR third part → one card', () => {
    const passage = 'India Gate is 42 m high. Shreya is 1 m tall visiting the memorial.';
    const shaped = shapeCaseStudyQuestions([
      casePart('38(i)', 'Find the angle of elevation.', passage, {
        diagrams: [{ label: 'Fig', diagramImageUrl: 'https://example.com/gate.png' }],
        marks: 2,
      }),
      casePart('38(ii)', 'How far is she standing?', '', { marks: 2 }),
      casePart('38', '', '', {
        marks: 1,
        orBranches: [
          { label: 'A', text: 'moves back from 45 to 30' },
          { label: 'B', text: 'find angle at 41/sqrt(3)' },
        ],
      }),
      casePart('39', 'Unrelated short answer', ''),
    ]);

    expect(shaped).toHaveLength(2);
    expect(shaped[0].questionType).toBe('case_study');
    expect(shaped[0].originalQuestionNumber).toBe('38');
    expect(shaped[0].subQuestions).toHaveLength(3);
    expect(shaped[0].diagrams?.[0]?.diagramImageUrl).toContain('gate.png');
    expect(shaped[0].orBranches).toBeUndefined();
    expect(shaped[1].originalQuestionNumber).toBe('39');
  });

  it('end-to-end: unsplit picnic/India Gate shape → one case_study', () => {
    const passage =
      'A picnic is arranged for students. Heights of 51 girls were recorded as follows.';
    const body =
      '(i) Find the median height.\n(ii) Find the mean height.\n(iii) Find the modal class.';
    const shaped = shapeCaseStudyQuestions([casePart('37', body, passage)]);
    expect(shaped).toHaveLength(1);
    expect(shaped[0].questionType).toBe('case_study');
    expect(shaped[0].subQuestions).toHaveLength(3);
  });
});

describe('capByParentQuestionNumber', () => {
  it('keeps all subparts when parents fit within the cap (full SQP shape)', () => {
    // 38 parents; case-study parents 36-38 have 4 subparts each → 35 + 12 = 47 items
    const items: Item[] = [];
    for (let n = 1; n <= 35; n += 1) items.push(q(String(n)));
    for (const parent of [36, 37, 38]) {
      for (const label of ['(i)', '(ii)', '(iii)(A)', '(iii)(B)']) {
        items.push(q(`${parent}${label}`));
      }
    }
    expect(items).toHaveLength(47);

    const capped = capByParentQuestionNumber(items, 80);
    expect(capped).toHaveLength(47);
    expect(capped.filter((item) => parentQuestionNumberOf(item) === '38')).toHaveLength(4);
  });

  it('would previously have dropped the tail with a flat slice(0, 40)', () => {
    const items: Item[] = [];
    for (let n = 1; n <= 35; n += 1) items.push(q(String(n)));
    for (const parent of [36, 37, 38]) {
      for (const label of ['(i)', '(ii)', '(iii)(A)', '(iii)(B)']) {
        items.push(q(`${parent}${label}`));
      }
    }
    const flatSliced = items.slice(0, 40);
    expect(flatSliced.some((item) => parentQuestionNumberOf(item) === '38')).toBe(false);

    const capped = capByParentQuestionNumber(items, 80);
    expect(capped.some((item) => parentQuestionNumberOf(item) === '38')).toBe(true);
  });

  it('drops whole parent groups beyond the cap, keeping admitted subparts intact', () => {
    const items: Item[] = [];
    for (let n = 1; n <= 90; n += 1) {
      items.push(q(String(n)));
      if (n % 10 === 0) items.push(q(`${n}(i)`), q(`${n}(ii)`));
    }
    const capped = capByParentQuestionNumber(items, 80);
    const parents = new Set(capped.map((item) => parentQuestionNumberOf(item)));
    expect(parents.size).toBe(80);
    expect(parents.has('80')).toBe(true);
    expect(parents.has('81')).toBe(false);
    // Subparts of admitted parent 80 all present
    expect(capped.filter((item) => parentQuestionNumberOf(item) === '80')).toHaveLength(3);
    // No stray subparts of dropped parents
    expect(capped.some((item) => parentQuestionNumberOf(item) === '90')).toBe(false);
  });

  it('admits items without numbers individually', () => {
    const items: Item[] = [{ body: 'no number' }, { body: 'also none' }];
    expect(capByParentQuestionNumber(items, 80)).toHaveLength(2);
    expect(capByParentQuestionNumber(items, 1)).toHaveLength(1);
  });
});

describe('WorksheetExtractService.assertCorrectorHealthy', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('throws a port-8030 message when health is unreachable', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('fetch failed')) as any;
    const service = new WorksheetExtractService(new ConfigService({}));
    await expect(service.assertCorrectorHealthy()).rejects.toThrow(/port 8030/);
  });

  it('resolves when /health is ok', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true }) as any;
    const service = new WorksheetExtractService(new ConfigService({}));
    await expect(service.assertCorrectorHealthy()).resolves.toBeUndefined();
  });

  it('sends the Physics pack subject on the extract form for Science classes', async () => {
    const encoder = new TextEncoder();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(`${JSON.stringify({ type: 'stage', node: 'receive', stage: 'ok' })}\n`),
          );
          controller.close();
        },
      }),
    }) as any;
    const service = new WorksheetExtractService(new ConfigService({}));
    const lines: string[] = [];
    for await (const line of service.streamExtractFromCorrectorFiles(
      [{ buffer: Buffer.from('%PDF'), mimeType: 'application/pdf', fileName: 'paper.pdf' }],
      'science',
    )) {
      lines.push(line);
    }
    expect(global.fetch).toHaveBeenCalled();
    const form = (global.fetch as jest.Mock).mock.calls[0][1].body as FormData;
    expect(form.get('subject')).toBe('physics');
    expect(form.get('stream')).toBe('true');
    expect(lines.join('')).toContain('"stage":"ok"');
  });

  it('defaults the extract form subject to math when omitted', async () => {
    const encoder = new TextEncoder();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(`${JSON.stringify({ type: 'heartbeat', stage: 'ok' })}\n`));
          controller.close();
        },
      }),
    }) as any;
    const service = new WorksheetExtractService(new ConfigService({}));
    for await (const _line of service.streamExtractFromCorrectorFiles([
      { buffer: Buffer.from('%PDF'), mimeType: 'application/pdf', fileName: 'paper.pdf' },
    ])) {
      /* drain */
    }
    const form = (global.fetch as jest.Mock).mock.calls[0][1].body as FormData;
    expect(form.get('subject')).toBe('math');
  });
});

describe('mapCorrectorSetupToExtractedQuestions layout-v2 trust-and-map', () => {
  const service = new WorksheetExtractService(new ConfigService({}));

  const v1Payload = {
    extractionPipeline: 'layout-v1' as const,
    questionPaperOcr: { text: '' },
    questions: [
      {
        questionNumber: '1',
        originalQuestionNumber: '1',
        question:
          'The system of equations has\n(A) No solution\n(B) Unique solution\n(C) Two solutions\n(D) Infinite solutions',
        confidence: 0.91,
      },
      {
        questionNumber: '24',
        originalQuestionNumber: '24',
        question:
          '(A) A horse, a cow and a goat are tied, each by ropes of length 7m. Find the area.\nOR\n(B) Find the area of the major segment of a circle of radius 7 cm.',
        orBranches: [
          {
            label: 'A',
            text: 'A horse, a cow and a goat are tied, each by ropes of length 7m. Find the area.',
          },
          {
            label: 'B',
            text: 'Find the area of the major segment of a circle of radius 7 cm.',
          },
        ],
        confidence: 0.8,
      },
    ],
  };

  function mappingSnapshot(questions: ExtractedWorksheetQuestion[]) {
    return questions.map((item) => ({
      originalQuestionNumber: item.originalQuestionNumber,
      questionNumber: item.questionNumber,
      questionType: item.questionType,
      body: item.body,
      options: item.options,
      orBranches: item.orBranches,
      passage: item.passage,
      marks: item.marks,
      subQuestions: item.subQuestions,
    }));
  }

  it('keeps v1 payload mapping unchanged (deep-equal freeze)', () => {
    const mapped = service.mapCorrectorSetupToExtractedQuestions(v1Payload as never);
    expect(mappingSnapshot(mapped)).toEqual([
      {
        originalQuestionNumber: '1',
        questionNumber: '1',
        questionType: 'mcq',
        body: 'The system of equations has',
        options: [
          { key: 'A', text: 'No solution' },
          { key: 'B', text: 'Unique solution' },
          { key: 'C', text: 'Two solutions' },
          { key: 'D', text: 'Infinite solutions' },
        ],
        orBranches: undefined,
        passage: undefined,
        marks: undefined,
        subQuestions: undefined,
      },
      {
        originalQuestionNumber: '24',
        questionNumber: '24',
        questionType: 'short_answer',
        body: '(A) A horse, a cow and a goat are tied, each by ropes of length 7m. Find the area.\nOR\n(B) Find the area of the major segment of a circle of radius 7 cm.',
        options: undefined,
        orBranches: [
          {
            label: 'A',
            text: 'A horse, a cow and a goat are tied, each by ropes of length 7m. Find the area.',
          },
          {
            label: 'B',
            text: 'Find the area of the major segment of a circle of radius 7 cm.',
          },
        ],
        passage: undefined,
        marks: undefined,
        subQuestions: undefined,
      },
    ]);
  });

  it('uses v2 orBranches directly and hard-blocks options', () => {
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '23',
          originalQuestionNumber: '23',
          question:
            '(a) Solve the following pair of equations algebraically : 101x + 102y = 304 102x + 101y = 305 OR (b) In a pair of supplementary angles, the greater angle exceeds the smaller by 50°.',
          questionType: 'short_answer',
          marks: 2,
          orBranches: [
            {
              label: 'A',
              text: 'Solve the following pair of equations algebraically : 101x + 102y = 304 102x + 101y = 305',
            },
            {
              label: 'B',
              text: 'In a pair of supplementary angles, the greater angle exceeds the smaller by 50°.',
              subParts: ['(i) keep me'],
            },
          ],
          options: [
            { key: 'A', text: 'should be ignored' },
            { key: 'B', text: 'also ignored' },
          ],
        },
      ],
    } as never);

    expect(mapped).toHaveLength(1);
    expect(mapped[0].options).toBeUndefined();
    expect(mapped[0].orBranches).toHaveLength(2);
    expect(mapped[0].orBranches?.[1].subParts).toEqual(['(i) keep me']);
    expect(mapped[0].questionType).not.toBe('mcq');
    expect(mapped[0].marks).toBe(2);
  });

  it('maps a v2 case-study payload without re-deriving subparts', () => {
    const passage =
      'In order to organise, Annual Sports Day, a school prepared an eight lane running track.';
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '36',
          originalQuestionNumber: '36',
          question:
            'Based on given information, answer the following questions, using concept of Arithmetic Progression.',
          passage,
          questionType: 'case_study',
          marks: 4,
          subQuestions: [
            { body: 'What is the length of the 6th lane?', questionNumber: '(i)', marks: 1 },
            {
              body: 'How long is the 8th lane than that of 4th lane?',
              questionNumber: '(ii)',
              marks: 1,
            },
            {
              body: '(a) While practicing for a race... OR (b) A student took one round each in lane 4 to lane 8...',
              questionNumber: '(iii)',
              marks: 2,
            },
          ],
        },
      ],
    } as never);

    expect(mapped).toHaveLength(1);
    expect(mapped[0].questionType).toBe('case_study');
    expect(mapped[0].passage).toBe(passage);
    expect(mapped[0].body).not.toBe(mapped[0].passage);
    expect(mapped[0].body).toContain('Based on given information');
    expect(mapped[0].subQuestions).toHaveLength(3);
    expect(mapped[0].marks).toBe(4);
  });

  it('propagates v2 marks and skips MCQ parsers for trusted options', () => {
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '11',
          originalQuestionNumber: '11',
          question: 'In the adjoining figure, PA and PB are tangents.',
          questionType: 'mcq',
          marks: 1,
          options: [
            { key: 'A', text: '3\\sqrt{2} cm' },
            { key: 'B', text: '6\\sqrt{2} cm' },
            { key: 'C', text: '3 cm' },
            { key: 'D', text: '6 cm' },
          ],
        },
      ],
    } as never);
    expect(mapped[0].marks).toBe(1);
    expect(mapped[0].questionType).toBe('mcq');
    expect(mapped[0].options).toHaveLength(4);
    expect(mapped[0].body).toBe('In the adjoining figure, PA and PB are tangents.');
  });

  it('keeps empty-stem OR questions and synthesizes a body', () => {
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '23',
          originalQuestionNumber: '23',
          question: '',
          questionType: 'short_answer',
          orBranches: [
            { label: 'A', text: 'Solve the pair of equations.' },
            { label: 'B', text: 'Find the supplementary angles.' },
          ],
        },
      ],
    } as never);
    expect(mapped).toHaveLength(1);
    expect(mapped[0].orBranches).toHaveLength(2);
    expect(mapped[0].body).toContain('Solve the pair of equations.');
    expect(mapped[0].body).toContain('OR');
    expect(mapped[0].body).toContain('Find the supplementary angles.');
  });

  it('appends short-answer subparts to the body exactly once', () => {
    const mappedMissing = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '22',
          originalQuestionNumber: '22',
          question: 'Find the probability that number on the card is',
          questionType: 'short_answer',
          subQuestions: [
            { body: 'a prime number', questionNumber: 'i' },
            { body: 'a perfect square', questionNumber: 'ii' },
          ],
        },
      ],
    } as never);
    expect(mappedMissing[0].subQuestions).toBeUndefined();
    expect(mappedMissing[0].body).toContain('Find the probability that number on the card is');
    expect(mappedMissing[0].body).toContain('(i) a prime number');
    expect(mappedMissing[0].body).toContain('(ii) a perfect square');
    expect(mappedMissing[0].body.split('a prime number')).toHaveLength(2);

    const mappedAlreadyInBody = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '22',
          originalQuestionNumber: '22',
          question:
            'Find the probability that number on the card is\n(i) a prime number\n(ii) a perfect square',
          questionType: 'short_answer',
          subQuestions: [
            { body: 'a prime number', questionNumber: 'i' },
            { body: 'a perfect square', questionNumber: 'ii' },
          ],
        },
      ],
    } as never);
    expect(mappedAlreadyInBody[0].subQuestions).toBeUndefined();
    expect(mappedAlreadyInBody[0].body.split('a prime number')).toHaveLength(2);
  });

  it('folds leftover short-answer subparts into the last OR branch as well as the body', () => {
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '28',
          originalQuestionNumber: '28',
          question: 'Prove that sqrt 5 is irrational.',
          questionType: 'long_answer',
          orBranches: [
            { label: 'A', text: 'Prove that sqrt 5 is irrational.' },
            {
              label: 'B',
              text: 'Let p, q and r be three distinct primes such that',
            },
          ],
          subQuestions: [
            { body: 'pqr + 1 is a composite number.', questionNumber: 'i' },
            { body: 'pqr + 1 is a prime number.', questionNumber: 'ii' },
          ],
        },
      ],
    } as never);
    expect(mapped[0].subQuestions).toBeUndefined();
    expect(mapped[0].orBranches?.[1].text).toContain('(i) pqr + 1 is a composite number.');
    expect(mapped[0].orBranches?.[1].text).toContain('(ii) pqr + 1 is a prime number.');
    expect(mapped[0].body).toContain('(i) pqr + 1 is a composite number.');
  });

  it('folds case-study top-level OR into a final subpart and keeps printed order', () => {
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '37',
          originalQuestionNumber: '37',
          question: 'Based on given information, answer the following questions.',
          passage: 'Situation I and Situation II describe the statue.',
          questionType: 'case_study',
          subQuestions: [
            { body: 'Represent Situation I with a diagram.', questionNumber: '(i)' },
            { body: 'Represent Situation II with a diagram.', questionNumber: '(ii)' },
          ],
          orBranches: [
            { label: 'A', text: 'Calculate the height of the Statue excluding the base.' },
            { label: 'B', text: 'Find the horizontal distance of point B from the Statue.' },
          ],
        },
      ],
    } as never);
    expect(mapped).toHaveLength(1);
    expect(mapped[0].orBranches).toBeUndefined();
    expect(mapped[0].subQuestions).toHaveLength(3);
    expect(mapped[0].subQuestions?.[0].body).toContain('Situation I');
    expect(mapped[0].subQuestions?.[1].body).toContain('Situation II');
    expect(mapped[0].subQuestions?.[2].questionNumber).toBe('(iii)');
    expect(mapped[0].subQuestions?.[2].body).toContain('OR');
    expect(mapped[0].subQuestions?.[2].body).toContain('Calculate the height');
  });

  it('prepends a non-directive stem onto a truncated case-study passage', () => {
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '38',
          originalQuestionNumber: '38',
          question:
            'Anurag purchased a farmhouse having a piece of land in the shape of a semicircle of diameter 70 m.',
          passage:
            'In part I, he planted saplings of Mango tree, in part II, he grew tomatoes and in part III, he grew oranges.',
          questionType: 'case_study',
          subQuestions: [
            { body: 'What is the measure of angle POA?', questionNumber: '(i)' },
          ],
        },
      ],
    } as never);
    expect(mapped[0].passage).toMatch(/^Anurag purchased a farmhouse/);
    expect(mapped[0].passage).toContain('In part I, he planted saplings');
    expect(mapped[0].body).toBe('');
  });

  it('still drops a genuinely empty item as an exam header', () => {
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '1',
          originalQuestionNumber: '1',
          question: 'Find the HCF of 12 and 18.',
          questionType: 'short_answer',
        },
        {
          questionNumber: '2',
          originalQuestionNumber: '2',
          question: '',
          questionType: 'short_answer',
        },
      ],
    } as never);
    expect(mapped.map((item) => item.originalQuestionNumber)).toEqual(['1']);
  });

  it('keeps a case-study with compound-key options as case_study with subparts', () => {
    const passage =
      'A particle of mass m and charge q experiences a force in an electric field.';
    const subQuestions = [
      { body: 'A negative ion enters a region of uniform magnetic field. It will :', questionNumber: '(i)' },
      {
        body: '(a) An electron is moving in a circular path.\nOR\n(b) An alpha particle moves in a circular path.',
        questionNumber: '(ii)',
      },
      { body: 'A charged particle enters with velocity v. Then E equals :', questionNumber: '(iii)' },
      { body: 'A current-element is held in air. B equal to :', questionNumber: '(iv)' },
    ];
    const mapped = service.mapCorrectorSetupToExtractedQuestions({
      extractionPipeline: 'layout-v2',
      questionPaperOcr: { text: '' },
      questions: [
        {
          questionNumber: '29',
          originalQuestionNumber: '29',
          question: subQuestions
            .map((part) => `(${part.questionNumber}) ${part.body}`)
            .join('\n'),
          passage,
          questionType: 'case_study',
          subQuestions,
          options: [
            { key: 'iA', text: 'go straight, undeviated' },
            { key: 'iB', text: 'describe a circular path' },
            { key: 'ii_a_A', text: '0.11 μs' },
            { key: 'ii_a_B', text: '0.28 μs' },
          ],
        },
      ],
    } as never);

    expect(mapped).toHaveLength(1);
    expect(mapped[0].questionType).toBe('case_study');
    expect(mapped[0].subQuestions).toHaveLength(4);
    expect(mapped[0].options).toBeUndefined();
    expect(mapped[0].passage).toBe(passage);
    expect(mapped[0].passage).not.toContain('negative ion');
  });
});
