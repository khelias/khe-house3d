/**
 * How far `createViewer` has got, as one number in 0..1 for `options.onProgress`.
 *
 * The stages a mount really runs share the 0..1 by their expected time (`EXPECTED_MS`, measured on the laptop
 * in the Foto garden and on the studio stage, 2026-12-13). A phone is slower by a factor, which moves every
 * stage alike. A stage that does not run is left out, and the others take its share, so the studio stage's
 * no-files load or `warmUp: false` does not jump.
 *
 * A stage that is one long await (a `compileAsync`) moves on a timer, linearly to 90% of its share over its
 * expected time and no further, so it never passes its own end before it resolves. The files are counted as
 * each settles. The value never decreases, stays under 1 until `finish`, and nothing is reported after
 * `stop` or `finish`.
 */
import { clamp01 } from '../core/index.js';
import type { ThemeName } from './viewer.js';

export interface Stage {
  id: string;
  /** Expected time in ms: the stage's weight. */
  ms: number;
  /** Moves on a timer once begun (an await with no progress of its own); otherwise only `set` moves it. */
  trickle?: boolean;
}

export interface ProgressTracker {
  /** Sets the stages still to run; one that has ended or been dropped stays out, and what is done stays done. */
  plan(stages: readonly Stage[]): void;
  /** Stage `id` starts; any stage ahead of it in the plan did not run and is left out. */
  begin(id: string): void;
  /** How far inside a stage that is not on a timer it is, 0..1 (the files settled over the files in all). */
  set(id: string, fraction: number): void;
  /** Stage `id` is done. */
  end(id: string): void;
  /** Leaves a stage out. */
  drop(id: string): void;
  /** Reports 1, once. */
  finish(): void;
  /** Clears the timer and reports nothing more (a dispose, a throw). */
  stop(): void;
}

/** How far a stage's timer goes before the stage ends: 90% of its share. */
export const TRICKLE_CAP = 0.9;
/** The timer's period, ms. */
const TRICKLE_MS = 100;
/** What a stage that is not finished reports at most: 1 is `finish`'s alone. */
const BELOW_ONE = 0.99;

/** Laptop ms per stage. */
export const EXPECTED_MS = { graphics: 60, files: 150, build: 150, compileFirst: 400, compileLater: 30, fades: 10, drawGarden: 150, drawStudio: 10 } as const;

/**
 * The stages a mount runs, in order: the ids `createViewer` begins and ends. `seasonal` is whether the scene has
 * season batches, which add a second compile (a guess, any lit garden's, until the scene is compiled). The draw's weight is the garden's measured in Foto, used for Päris's garden too.
 */
export function mountStages({ theme, files, studio, warm, seasonal }: { theme: ThemeName; files: boolean; studio: boolean; warm: boolean; seasonal: boolean }): Stage[] {
  const garden = !studio;
  return [
    { id: 'graphics', ms: EXPECTED_MS.graphics, trickle: true },
    ...(files ? [{ id: 'files', ms: EXPECTED_MS.files }] : []),
    { id: 'build', ms: EXPECTED_MS.build },
    ...(!warm ? [] : [
      ...(seasonal ? [{ id: 'compile-season', ms: EXPECTED_MS.compileFirst, trickle: true }] : []),
      { id: 'compile', ms: seasonal ? EXPECTED_MS.compileLater : EXPECTED_MS.compileFirst, trickle: true },
      ...(theme === 'simple' ? [] : [{ id: 'fades', ms: EXPECTED_MS.fades, trickle: true }]),
      { id: 'draw', ms: garden ? EXPECTED_MS.drawGarden : EXPECTED_MS.drawStudio },
    ]),
  ];
}

const NONE: ProgressTracker = { plan() {}, begin() {}, set() {}, end() {}, drop() {}, finish() {}, stop() {} };

/** A tracker reporting to `report`, or one that does nothing without it. */
export function createProgress(report: ((done: number) => void) | undefined): ProgressTracker {
  if (!report) return NONE;
  let stages: Stage[] = [];
  const gone = new Set<string>();
  let floor = 0, last = 0, over = false;
  let current: { stage: Stage; at: number; inner: number } | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const weight = (list: readonly Stage[]): number => list.reduce((a, s) => a + s.ms, 0);
  const clear = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  // a consumer's callback that throws must not break the mount, the file loads or the frame loop
  const tell = (v: number): void => {
    try {
      report(v);
    } catch (e) {
      console.warn('house3d: onProgress threw', e);
    }
  };
  const push = (v: number): void => {
    v = Math.min(BELOW_ONE, v);
    if (v > last) {
      last = v;
      tell(v);
    }
  };
  const emit = (): void => {
    if (over || !current) return;
    const { stage, at } = current;
    const inner = stage.trickle ? TRICKLE_CAP * Math.min(1, (Date.now() - at) / stage.ms) : current.inner;
    // the timer has nothing more to say once the stage is at its cap
    if (stage.trickle && inner >= TRICKLE_CAP) clear();
    push(floor + (1 - floor) * ((stage.ms * inner) / weight(stages)));
  };
  const leave = (id: string): void => {
    gone.add(id);
    if (current?.stage.id === id) {
      clear();
      current = null;
    }
  };
  return {
    plan(next) {
      if (over) return;
      stages = next.filter((s) => !gone.has(s.id));
      if (current && !stages.some((s) => s.id === current!.stage.id)) {
        clear();
        current = null;
      }
    },
    begin(id) {
      const i = stages.findIndex((s) => s.id === id);
      if (over || i < 0) return;
      for (const s of stages.slice(0, i)) gone.add(s.id);
      stages = stages.slice(i);
      clear();
      current = { stage: stages[0]!, at: Date.now(), inner: 0 };
      if (current.stage.trickle) timer = setInterval(emit, TRICKLE_MS);
      emit();
    },
    set(id, fraction) {
      if (over || current?.stage.id !== id) return;
      current.inner = clamp01(fraction);
      emit();
    },
    end(id) {
      const i = stages.findIndex((s) => s.id === id);
      if (over || i < 0) return;
      floor += (1 - floor) * (weight(stages.slice(0, i + 1)) / weight(stages));
      leave(id);
      stages = stages.slice(i + 1);
      push(floor);
    },
    drop(id) {
      if (over) return;
      leave(id);
      stages = stages.filter((s) => s.id !== id);
    },
    finish() {
      if (over) return;
      over = true;
      clear();
      last = 1;
      tell(1);
    },
    stop() {
      over = true;
      clear();
    },
  };
}
