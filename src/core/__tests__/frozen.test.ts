// The frozen answers' question keys: a question changed in place fails and says which, the rest read on.
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { answerOf, questionKey, type Questions } from './frozen.js';
import { ROOT } from './helpers.js';

const asked = [['roofPeak', [{ id: 'main' }]], ['panelGrid', [4.5, 2, 8]]];
const recorded = (qs: unknown[]): Questions[string] => {
  const keys = qs.map(questionKey);
  const chain = createHash('sha256');
  for (const k of keys) chain.update(k);
  return { keys: keys.map((k) => k.slice(0, 2)).join(''), all: chain.digest('hex').slice(0, 16) };
};
const ask = (r: Questions[string], qs: unknown[]): unknown[] => {
  const chain = createHash('sha256');
  return qs.map((q, i) => answerOf(['peak', 'grid'], r, chain, i, q, '"t" in frozen/x.json.gz'));
};

describe('frozen answers', () => {
  test('the questions they were given to get them', () => {
    expect(ask(recorded(asked), asked)).toEqual(['peak', 'grid']);
  });

  test('a question changed in place fails and names its answer and the question', () => {
    const changed = [asked[0], ['panelGrid', [4.5, 2, 9]]];
    expect(() => ask(recorded(asked), changed)).toThrow('frozen answer #1 for "t" in frozen/x.json.gz was given to another question; the test now asks ["panelGrid",[4.5,2,9]]');
  });

  test('a change whose byte agrees is caught by the hash of all the questions', () => {
    let n = 0;
    while (questionKey(['panelGrid', [n]]).slice(0, 2) !== questionKey(asked[1]).slice(0, 2)) n++;
    expect(() => ask(recorded(asked), [asked[0], ['panelGrid', [n]]])).toThrow('one of its 2 questions changed');
  });

  test('a test without recorded questions is told how to record them', () => {
    expect(() => answerOf(['a'], undefined, createHash('sha256'), 0, 'q', '"t"')).toThrow('FROZEN_QUESTIONS=record');
  });

  test('a question past the recorded ones says so', () => {
    expect(() => answerOf(['a', 'b'], recorded(asked.slice(0, 1)), createHash('sha256'), 1, asked[1], '"t"')).toThrow('question #1 of "t" was not asked when its questions were recorded');
  });

  test('a temp folder does not change a key, a path in it does', () => {
    expect(questionKey([join(tmpdir(), 'house3d-scan-abc123', 'variant.md')])).toBe(questionKey([join(tmpdir(), 'house3d-scan-zzz999', 'variant.md')]));
    expect(questionKey([`${ROOT}a.md`])).not.toBe(questionKey([`${ROOT}b.md`]));
  });

  test('what a test wrote to a temp file or folder is part of its question', () => {
    const dir = mkdtempSync(join(tmpdir(), 'house3d-key-')), file = join(dir, 'house.md');
    try {
      const keys = ['one', 'two', 'one'].map((text) => {
        writeFileSync(file, text);
        return [questionKey(['scan', file]), questionKey(['scan', dir])];
      });
      expect(keys[1]![0]).not.toBe(keys[0]![0]);
      expect(keys[1]![1]).not.toBe(keys[0]![1]);
      expect(keys[2]).toEqual(keys[0]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('noise in a number\'s last digits is no other question, a change over the answers\' tolerance is', () => {
    expect(questionKey([{ floor: 0.1 + 0.2 }])).toBe(questionKey([{ floor: 0.3 }]));
    expect(questionKey([1.1 * 3])).toBe(questionKey([3.3]));
    expect(questionKey([Math.cos(Math.PI / 2), -1e-17])).toBe(questionKey([0, 0]));
    expect(questionKey([2.900000005])).not.toBe(questionKey([2.9]));
    // in a string the digits are what is asked
    expect(questionKey(['0.30000000000000004'])).not.toBe(questionKey(['0.3']));
  });
});
