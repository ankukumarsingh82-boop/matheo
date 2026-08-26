import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildOrChoiceDisplay,
  normalizeBranchLabel,
  stripLeadingBranchLabel,
} from './or-choice-display.ts';

describe('normalizeBranchLabel', () => {
  it('strips wrapping parens and lowercases a single letter', () => {
    assert.equal(normalizeBranchLabel('(a)', 0), 'a');
    assert.equal(normalizeBranchLabel('A', 0), 'a');
    assert.equal(normalizeBranchLabel('((b))', 1), 'b');
  });
});

describe('stripLeadingBranchLabel', () => {
  it('removes ((a)) / (a) / a) prefixes', () => {
    assert.equal(
      stripLeadingBranchLabel('((a)) Prove that $\\sqrt{5}$ is irrational.', 'a'),
      'Prove that $\\sqrt{5}$ is irrational.',
    );
    assert.equal(stripLeadingBranchLabel('(b) Let p, q and r', '(b)'), 'Let p, q and r');
  });
});

describe('buildOrChoiceDisplay', () => {
  it('splits a complete body on a standalone OR line so nested subparts stay on branch b', () => {
    const body = [
      '((a)) Prove that $\\sqrt{5}$ is an irrational number.',
      'OR',
      '((b)) Let $p$, $q$ and $r$ be three distinct prime numbers.',
      'Check whether $p q r + q$ is a composite number or not.',
      'Further, give an example for 3 distinct primes $p,q,r$ such that',
      '((i)) $p q r + 1$ is a composite number.',
      '((ii)) $p q r + 1$ is a prime number.',
    ].join('\n');
    const display = buildOrChoiceDisplay(body, [
      { label: 'A', text: 'Prove that $\\sqrt{5}$ is an irrational number.' },
      { label: 'B', text: 'Let $p$, $q$ and $r$ be three distinct prime numbers. Further, give an example such that' },
    ]);
    assert.ok(display);
    assert.equal(display.stem, undefined);
    assert.equal(display.branches[0].label, 'a');
    assert.equal(display.branches[0].text, 'Prove that $\\sqrt{5}$ is an irrational number.');
    assert.match(display.branches[1].text, /composite number or not/);
    assert.match(display.branches[1].text, /\$p q r \+ 1\$ is a composite number/);
    assert.match(display.branches[1].text, /\$p q r \+ 1\$ is a prime number/);
  });

  it('keeps a short shared stem and still shows both structured branches', () => {
    const display = buildOrChoiceDisplay('Answer any one of the following.', [
      { label: 'A', text: 'Prove that $\\sqrt{5}$ is an irrational number.' },
      { label: 'B', text: 'Let p, q and r be three distinct primes.' },
    ]);
    assert.equal(display?.stem, 'Answer any one of the following.');
    assert.equal(display?.branches[0].text, 'Prove that $\\sqrt{5}$ is an irrational number.');
    assert.equal(display?.branches[1].text, 'Let p, q and r be three distinct primes.');
  });

  it('appends leftover body and branch.subParts onto branch b when body does not split', () => {
    const display = buildOrChoiceDisplay(
      'Prove sqrt5. Let p q r such that (i) composite (ii) prime',
      [
        { label: 'A', text: 'Prove sqrt5.' },
        {
          label: 'B',
          text: 'Let p q r such that',
          subParts: ['(i) composite'],
        },
      ],
    );
    assert.ok(display);
    assert.match(display.branches[1].text, /Let p q r such that/);
    assert.match(display.branches[1].text, /\(i\) composite/);
    assert.match(display.branches[1].text, /\(ii\) prime/);
  });

  it('returns undefined for a long teacher replacement that no longer contains branch A', () => {
    const display = buildOrChoiceDisplay(
      'This entire question was rewritten by the teacher and is now a single long paragraph without the original alternatives at all.',
      [
        { label: 'A', text: 'Prove that sqrt 5 is irrational.' },
        { label: 'B', text: 'Let p q r be primes.' },
      ],
    );
    assert.equal(display, undefined);
  });
});
