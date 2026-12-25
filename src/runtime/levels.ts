// The storey view: which lift bands are shown, each easing to its target (v1 house3d.js setLevel and the
// frame loop's fades). A band is either 1 (shown) or 0 (lifted away); `setBandFade` carries the lift,
// the fade and the band's shadow rule.
import { bandTargets } from '../core/index.js';
import { ease } from './frame.js';

/** What the levels drive: the assembled scene's `setBandFade`. */
export interface BandFades {
  setBandFade(band: number, fade: number): void;
}

export class Levels {
  private cur: number[];
  private to: number[];
  private shownAt: (number | null)[];
  /** The storey seen from inside, or null with the roof on. */
  level: number | null = null;

  constructor(private readonly scene: BandFades, readonly bands: number, level: number | null = null) {
    const ok = level === null || (Number.isInteger(level) && level >= 0 && level < bands);
    this.level = ok ? level : null;
    this.to = bandTargets(this.level, bands);
    this.cur = [...this.to];
    this.shownAt = this.cur.map(() => null);
    this.apply();
  }

  /** The mode the level stands for: 'open' is the top storey, 'roof' the roof on. */
  get mode(): 'open' | 'roof' {
    return this.level === null ? 'roof' : 'open';
  }

  /** Storey `k` from inside (bands from k up lifted), or null for the roof on; out-of-range levels are ignored. */
  setLevel(k: number | null, instant = false): void {
    if (k !== null && !(Number.isInteger(k) && k >= 0 && k < this.bands)) return;
    this.level = k;
    this.to = bandTargets(k, this.bands);
    if (instant) this.cur = [...this.to];
    this.apply();
  }

  setMode(mode: 'open' | 'roof', instant = false): void {
    this.setLevel(mode === 'open' ? Math.max(0, this.bands - 1) : null, instant);
  }

  /** One frame's easing by step `k` (frameStep's); true while any band is still moving. */
  update(k: number): boolean {
    let moving = false;
    for (let i = 0; i < this.cur.length; i++) {
      const next = ease(this.cur[i]!, this.to[i]!, k);
      if (next !== this.to[i]) moving = true;
      this.cur[i] = next;
    }
    this.apply();
    return moving;
  }

  /** A band's current fade, 0 to 1. */
  fade(band: number): number {
    return this.cur[band] ?? 1;
  }

  private apply(): void {
    this.cur.forEach((f, i) => {
      if (this.shownAt[i] === f) return;
      this.shownAt[i] = f;
      this.scene.setBandFade(i, f);
    });
  }
}
