// Adaptive quality governor: frame times in, a quality level out. Pure (no renderer, no DOM), so the
// viewer applies a Level's values itself. A level never removes a light: lights:false means intensity
// zero (glow only), because adding or removing a light recompiles every material.

export interface Level {
  index: number;
  pixelRatio: number;
  shadowMap: number;
  lights: boolean;
}

/** What the device reports; the same signals v1's autoQuality reads. */
export interface QualityHint {
  cores?: number;
  memory?: number;
  coarse?: boolean;
  mobile?: boolean;
}

export interface GovernorOptions {
  deviceRatio?: number;
  maxShadowMap?: number;
  startIndex?: number;
  budgetMs?: number;
  /** Rising needs the median under budgetMs * riseRatio; 0.7 would be unreachable at 60 Hz vsync. */
  riseRatio?: number;
  windowSize?: number;
  dropMs?: number;
  riseMs?: number;
  cooldownMs?: number;
  holdMs?: number;
  /** A pixel ratio every level's run passes through, beside the half steps. */
  ratio?: number;
  /** What a level's pixel ratio comes to on the view as it is now (`fitRatio`); levels that come to the same count as one. */
  drawn?: (ratio: number) => number;
}

const PIXEL_STEP = 0.5;
const MIN_SAMPLES = 10;
const MAX_FRAME_MS = 500;
const MAX_HOLD_DOUBLINGS = 3;
// v1's pixelRatioFor caps: 2 on the high tier, 1.5 on the light tier
const HIGH_RATIO_CAP = 2;
const LOW_RATIO_CAP = 1.5;
const LOW_CORES = 4;
const LOW_MEMORY = 4;
// a look that costs little to draw: this much past the screen's own ratio, within these
const SHARP_OVER = 1.5;
const SHARP_MIN = 2;
const SHARP_CAP = 3;
const SHARP_LOW_START = 2;
// past the screen's own ratio a picture holds at most this many pixels (each costs some 32 bytes with its four samples),
// and no side of it is longer than WebGPU's default texture limit
const MAX_PIXELS = 12e6;
const MAX_SIDE = 8192;

const isLow = (hint: QualityHint): boolean => (hint.cores ?? 8) <= LOW_CORES || (hint.memory ?? 8) <= LOW_MEMORY || !!hint.coarse || !!hint.mobile;

/** Best to worst: pixel ratio steps down to 1, then smaller shadow maps, lights off. */
export function levelTable(deviceRatio: number, maxShadowMap = 2048, through?: number): Level[] {
  const dpr = deviceRatio > 1 ? deviceRatio : 1;
  const ratios: number[] = [];
  for (let r = dpr; r > 1; r -= PIXEL_STEP) ratios.push(r);
  ratios.push(1);
  if (through !== undefined && through > 1 && through < dpr && !ratios.includes(through)) ratios.splice(ratios.findIndex((r) => r < through), 0, through);
  const steps = [
    ...ratios.map((pixelRatio) => ({ pixelRatio, shadowMap: maxShadowMap, lights: true })),
    { pixelRatio: 1, shadowMap: maxShadowMap / 2, lights: true },
    { pixelRatio: 1, shadowMap: maxShadowMap / 4, lights: true },
    { pixelRatio: 1, shadowMap: maxShadowMap / 4, lights: false },
  ];
  return steps.map((s, index) => ({ index, ...s }));
}

/** Where to start: the pixel ratio v1 would pick (cap 1.5 on a weak or touch device, else 2). */
export function startLevel(deviceRatio: number, hint: QualityHint = {}, maxShadowMap = 2048): Level {
  const cap = isLow(hint) ? LOW_RATIO_CAP : HIGH_RATIO_CAP;
  const table = levelTable(deviceRatio, maxShadowMap);
  return table.find((l) => l.pixelRatio <= cap) ?? table[table.length - 1]!;
}

/**
 * The best pixel ratio of a look that costs little to draw: fence bars, twigs and lights thinner than a pixel blink as
 * the view turns, the less the finer it is drawn. A weak or touch device keeps to its screen's own ratio, any other
 * draws past it.
 */
export function sharpRatio(deviceRatio: number, hint: QualityHint = {}): number {
  const own = deviceRatio > 1 ? deviceRatio : 1;
  return Math.min(SHARP_CAP, isLow(hint) ? own : Math.max(SHARP_MIN, own * SHARP_OVER));
}

/** The governor of such a look: it starts at its best, a weak or touch device at 2 at most and rises from there. */
export function sharpGovernor(deviceRatio: number, hint: QualityHint = {}, drawn?: (ratio: number) => number): Governor {
  const best = sharpRatio(deviceRatio, hint), ratio = Math.min(best, isLow(hint) ? SHARP_LOW_START : SHARP_CAP);
  return new Governor({ deviceRatio: best, ratio, startIndex: levelTable(best, undefined, ratio).findIndex((l) => l.pixelRatio <= ratio), ...(drawn && { drawn }) });
}

/** A level's pixel ratio for a view of this size, CSS pixels: what its graphics can hold. */
export function fitRatio(ratio: number, deviceRatio: number, width: number, height: number): number {
  const own = Math.min(ratio, Math.max(1, deviceRatio));
  return Math.min(Math.max(own, Math.min(ratio, Math.sqrt(MAX_PIXELS / (width * height)))), MAX_SIDE / Math.max(width, height));
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export class Governor {
  readonly levels: readonly Level[];
  private readonly startIndex: number;
  private readonly budget: number;
  private readonly riseBelow: number;
  private readonly windowSize: number;
  private readonly dropMs: number;
  private readonly riseMs: number;
  private readonly cooldownMs: number;
  private readonly holdMs: number;
  private readonly drawn: (ratio: number) => number;

  private index = 0;
  private window: number[] = [];
  private clock = 0;
  private cooldown = 0;
  private over = 0;
  private comfy = 0;
  private lastRise: { to: number; at: number } | null = null;
  private heldUntil = new Map<number, number>();
  private failures = new Map<number, number>();

  constructor(options: GovernorOptions = {}) {
    this.levels = levelTable(options.deviceRatio ?? 1, options.maxShadowMap, options.ratio);
    this.startIndex = Math.min(Math.max(options.startIndex ?? 0, 0), this.levels.length - 1);
    this.budget = options.budgetMs ?? 1000 / 45;
    this.riseBelow = this.budget * (options.riseRatio ?? 0.8);
    this.windowSize = options.windowSize ?? 30;
    this.dropMs = options.dropMs ?? 1000;
    this.riseMs = options.riseMs ?? 6000;
    this.cooldownMs = options.cooldownMs ?? 1500;
    this.holdMs = options.holdMs ?? 30000;
    this.drawn = options.drawn ?? ((ratio) => ratio);
    this.index = this.startIndex;
  }

  get level(): Level {
    return this.levels[this.index]!;
  }

  reset(): void {
    this.index = this.startIndex;
    this.clock = 0;
    this.cooldown = 0;
    this.lastRise = null;
    this.heldUntil.clear();
    this.failures.clear();
    this.clearWindow();
  }

  /** Feed one frame time; returns the new level only when it changed. */
  update(dtMs: number): Level | null {
    if (!(dtMs > 0) || dtMs > MAX_FRAME_MS) return null;
    this.clock += dtMs;
    if (this.cooldown > 0) {
      this.cooldown -= dtMs;
      return null;
    }
    this.window.push(dtMs);
    if (this.window.length > this.windowSize) this.window.shift();
    if (this.window.length < MIN_SAMPLES) return null;

    const m = median(this.window);
    this.over = m > this.budget ? this.over + dtMs : 0;
    this.comfy = m < this.riseBelow ? this.comfy + dtMs : 0;

    if (this.over >= this.dropMs) {
      const lower = this.next(1);
      if (lower !== null) return this.move(lower);
    }
    const target = this.comfy >= this.riseMs ? this.next(-1) : null;
    if (target !== null && this.clock >= (this.heldUntil.get(target) ?? 0)) {
      return this.move(target);
    }
    return null;
  }

  /** The nearest level that way which draws otherwise than this one, or null. */
  private next(way: 1 | -1): number | null {
    const now = this.level;
    for (let i = this.index + way; i >= 0 && i < this.levels.length; i += way) {
      const l = this.levels[i]!;
      if (l.shadowMap !== now.shadowMap || l.lights !== now.lights || this.drawn(l.pixelRatio) !== this.drawn(now.pixelRatio)) return i;
    }
    return null;
  }

  private move(to: number): Level {
    const from = this.index;
    if (to > from) {
      // dropping straight back from a level it just rose into: keep it out for longer each time
      if (this.lastRise?.to === from && this.clock - this.lastRise.at < this.holdMs) {
        const n = this.failures.get(from) ?? 0;
        this.heldUntil.set(from, this.clock + this.holdMs * 2 ** Math.min(n, MAX_HOLD_DOUBLINGS));
        this.failures.set(from, n + 1);
      }
      this.lastRise = null;
    } else {
      this.lastRise = { to, at: this.clock };
    }
    this.index = to;
    this.cooldown = this.cooldownMs;
    this.clearWindow();
    return this.level;
  }

  private clearWindow(): void {
    this.window = [];
    this.over = 0;
    this.comfy = 0;
  }
}
