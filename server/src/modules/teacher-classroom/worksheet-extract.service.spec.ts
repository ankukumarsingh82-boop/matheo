import {
  capByParentQuestionNumber,
  parentQuestionNumberOf,
} from './worksheet-extract.service';

type Item = { originalQuestionNumber?: string; questionNumber?: string; body?: string };

function q(originalQuestionNumber: string, questionNumber?: string): Item {
  return { originalQuestionNumber, questionNumber: questionNumber ?? originalQuestionNumber };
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
