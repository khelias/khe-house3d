// Adaptive quality governor: frame times in, a quality level out. Pure (no renderer, no DOM), so the
// viewer applies a Level's values itself. A level never removes a light: lights:false means intensity
// zero (glow only), because adding or removing a light recompiles every material.

export interface Level {
  index: number;
  pixelRatio: number;
  shadowMap: number;
  detail: boolean;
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

/** Best to worst: pixel ratio steps down to 1, then smaller shadow maps, detail off, lights off. */
export function levelTable(deviceRatio: number, maxShadowMap = 2048): Level[] {
  const dpr = deviceRatio > 1 ? deviceRatio : 1;
  const ratios: number[] = [];
  for (let r = dpr; r > 1; r -= PIXEL_STEP) ratios.push(r);
  ratios.push(1);
  const steps = [
    ...ratios.map((pixelRatio) => ({ pixelRatio, shadowMap: maxShadowMap, detail: true, lights: true })),
    { pixelRatio: 1, shadowMap: maxShadowMap / 2, detail: true, lights: true },
    { pixelRatio: 1, shadowMap: maxShadowMap / 4, detail: true, lights: true },
    { pixelRatio: 1, shadowMap: maxShadowMap / 4, detail: false, lights: true },
    { pixelRatio: 1, shadowMap: maxShadowMap / 4, detail: false, lights: false },
  ];
  return steps.map((s, index) => ({ index, ...s }));
}

/** Where to start: the pixel ratio v1 would pick (cap 1.5 on a weak or touch device, else 2). */
export function startLevel(deviceRatio: number, hint: QualityHint = {}, maxShadowMap = 2048): Level {
  const low = (hint.cores ?? 8) <= LOW_CORES || (hint.memory ?? 8) <= LOW_MEMORY || !!hint.coarse || !!hint.mobile;
  const cap = low ? LOW_RATIO_CAP : HIGH_RATIO_CAP;
  const table = levelTable(deviceRatio, maxShadowMap);
  return table.find((l) => l.pixelRatio <= cap) ?? table[table.length - 1]!;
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
    this.levels = levelTable(options.deviceRatio ?? 1, options.maxShadowMap);
    this.startIndex = Math.min(Math.max(options.startIndex ?? 0, 0), this.levels.length - 1);
    this.budget = options.budgetMs ?? 1000 / 45;
    this.riseBelow = this.budget * (options.riseRatio ?? 0.8);
    this.windowSize = options.windowSize ?? 30;
    this.dropMs = options.dropMs ?? 1000;
    this.riseMs = options.riseMs ?? 6000;
    this.cooldownMs = options.cooldownMs ?? 1500;
    this.holdMs = options.holdMs ?? 30000;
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

    if (this.over >= this.dropMs && this.index < this.levels.length - 1) return this.move(this.index + 1);
    const target = this.index - 1;
    if (this.comfy >= this.riseMs && target >= 0 && this.clock >= (this.heldUntil.get(target) ?? 0)) {
      return this.move(target);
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
