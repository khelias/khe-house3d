// The validator against Python's, by mutation: the four made-up houses with a key deleted, an
// unknown key added, a value given another type, zeroed, negated or sent out of range, a rect's
// corners swapped, and so on (mutations.ts, 47,909 of them), a deterministic sample of which goes
// to house3d_model.validate() in one Python process and to validateLayers(). Python is the
// reference: a Python exception counts as a refusal (full_model would die with exit 1 on it), and
// the only allowed disagreements are the lists below, each with its reason. The lists are exact:
// a disagreement outside them fails, and so does a listed rule no sampled case hits.
import { describe, expect, test } from 'vitest';
import { validateLayers } from '../../core/index.js';
import { python } from '../../core/__tests__/helpers.js';
import { allMutations, mutate } from './mutations.js';
import type { Mutation } from './mutations.js';

/**
 * Python refuses and v2 accepts: Python's first problem against what it is, and why v2 has no such rule.
 * The rules v2 has are in src/core/geometry-rules.ts and storey-rules.ts, whose headers list
 * them, and so appear nowhere here.
 */
const GAPS: { rule: RegExp; why: string; example: string }[] = [
  { rule: /^future item pv: its rectangle is not (inside|on one face)/, why: 'a PV item\'s rectangle on its roof needs the roof faces and a surface sample (pv_face), not ported', example: 'fixture-model.md /geometry/roofs/wingN/outline swap-first-two' },
  { rule: /^future item pv: \d+ panels do not fit/, why: 'the panel packing (panel_fit) is not ported', example: 'fixture-model.md /private/future/items/0/panels plus-1000' },
  { rule: /^car: /, why: 'the car\'s path against its straight line, its room and the drive gate (_validate_car, _validate_drive) is not ported', example: 'fixture-model.md /private/car/path/0 swap-first-two' },
];

/** v2 refuses and Python accepts, by design: the schema describes the format, Python only checks what it reads. */
const BY_DESIGN: { test: (problems: ReturnType<typeof validateLayers>) => boolean; why: string; examples: string[] }[] = [
  {
    test: (ps) => ps.every((p) => /^\/(rooms\/\d+|showcase\/features\/\d+)(\/id)?$/.test(p.path)),
    why: 'the schema requires an id on a room and a showcase feature (Python\'s with_room_names crashes without a room\'s id); decision of the foundation plan',
    examples: ['fixture-model.md /rooms/rooms/4/id delete', 'fixture-model.md /showcase/showcase/features/0/id delete'],
  },
  {
    test: (ps) => ps.every((p) => p.source === 'schema'),
    why: 'the schema types fields Python never reads (a device\'s type, a room\'s no, units, axes, showcase texts, georef fields, site sub-objects)',
    examples: ['fixture-model.md /private/devices/1/type to-number', 'fixture-model.md /rooms/rooms/0/no to-number', 'fixture-model.md /geometry/units to-number', 'fixture-model.md /geometry/georef/crs to-number'],
  },
];

/** Python spends minutes on a million-metre PV size (pv_face samples a 0.05 m grid over it). */
const SKIP = /\/private\/future\/items\/\d+\/size\/\d million$/;

const stride = (list: Mutation[], n: number): Mutation[] => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / n)) === 0).slice(0, n);

describe('validateLayers against house3d_model.validate() on mutated houses', () => {
  test('the only disagreements are the listed ones', { timeout: 120000 }, () => {
    const all = allMutations().filter((m) => !SKIP.test(m.name));
    const byName = new Map(all.map((m) => [m.name, m]));
    const keys = all.filter((m) => /\b(delete|stray-key)$/.test(m.name));
    const values = all.filter((m) => !/\b(delete|stray-key)$/.test(m.name));
    const pinned = [...GAPS.map((g) => g.example), ...BY_DESIGN.flatMap((b) => b.examples)].map((n) => byName.get(n) as Mutation);
    expect(pinned.every(Boolean), 'every pinned example is a mutation').toBe(true);
    const sample = [...new Map([...stride(keys, 200), ...stride(values, 200), ...pinned].map((m) => [m.name, m])).values()];
    expect(sample.length).toBeGreaterThanOrEqual(400);

    // [problem count, first problem]: -1 an exception (a refusal), -2 stuck for more than 1.5 s (no verdict)
    const py = python<[number, string][]>(
      `
import signal
import house3d_model as m
class Stuck(BaseException):
    pass
def alarm(*a):
    raise Stuck()
signal.signal(signal.SIGALRM, alarm)
def verdict(c):
    signal.setitimer(signal.ITIMER_REAL, 1.5)
    try:
        p = m.validate(c)
        return [len(p), p[0] if p else '']
    except Stuck:
        return [-2, 'stuck']
    except Exception as e:
        return [-1, type(e).__name__]
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
print(json.dumps([verdict(c) for c in json.load(sys.stdin)]))
`,
      sample.map(mutate),
    );

    const unlisted: string[] = [];
    const hitGaps = new Set<number>(), hitDesign = new Set<number>();
    let stuck = 0, agreed = 0;
    sample.forEach((m, i) => {
      const [n, first] = py[i] as [number, string];
      if (n === -2) return void stuck++;
      const ts = validateLayers(mutate(m));
      if ((n !== 0) === (ts.length > 0)) return void agreed++;
      if (n !== 0) {
        const g = GAPS.findIndex((x) => x.rule.test(first));
        if (g < 0) unlisted.push(`${m.name}: python refuses (${first}), v2 accepts`);
        else hitGaps.add(g);
      } else {
        const d = BY_DESIGN.findIndex((x) => x.test(ts));
        if (d < 0) unlisted.push(`${m.name}: v2 refuses (${ts[0]?.path} ${ts[0]?.message}), python accepts`);
        else hitDesign.add(d);
      }
    });
    expect(unlisted, 'disagreements that are on no list').toEqual([]);
    expect(GAPS.filter((_, i) => !hitGaps.has(i)).map((g) => g.example), 'listed gaps no sampled case hits').toEqual([]);
    expect(BY_DESIGN.filter((_, i) => !hitDesign.has(i)).map((b) => b.why), 'listed by-design cases no sampled case hits').toEqual([]);
    expect(stuck).toBeLessThanOrEqual(2);
    expect(agreed).toBeGreaterThan(sample.length * 0.8);
  });
});
