// Runtime glow driver controller (v1 layers/fixtures.js:143-161 and layers/doorglow.js:83-138):
// drives the theme's glow driver slots from markers and night, and supplies the overlay's `ghost`
// point for an alert door marker so it moves onto the glowing door opening.
import type { DoorRef } from '../compiler/index.js';
import { levelOf, type HouseModel, type Storeys } from '../core/index.js';
import { LED_DAY_LEVEL } from '../materials/index.js';
import { ease } from './frame.js';
import type { OverlayMarker, Vec3 } from './overlay.js';

export const DOOR_MATCH = 1.6;
const DOOR_SHOWN = 0.99;
const DOOR_EASE = 15;
/** The festive LEDs' share by day (v1 LED_DAY_LEVEL) and the car's lamps' (v1's bars stand dim by day: 0.2 here, the night takes them to 1) and of their halos (a trace). */
export const LAMP_DAY_LEVEL = 0.2, LAMP_HALO_DAY_LEVEL = 0.1;

const DAY_LEVEL: Record<string, number> = { 'festive:led': LED_DAY_LEVEL, 'car:lamp': LAMP_DAY_LEVEL, 'car:halo': LAMP_HALO_DAY_LEVEL };

/** What a driver ref aims at for a night grade (0 day, 1 night), for the refs the night alone sets: the festive lights, the car's lamps, a constant `on`. */
export function nightGoal(ref: string, night: number): number {
  const day = DAY_LEVEL[ref];
  if (day !== undefined) return day + (1 - day) * night;
  if (ref === 'on') return 1;
  return night;
}

/** The lift band of a `band:<k>` ref, a night light on what that band lifts away, else null. */
export const bandOfRef = (ref: string): number | null => (ref.startsWith('band:') ? Number(ref.slice('band:'.length)) : null);

export interface DriverSink {
  setDriver?(index: number, value: number): void;
}

export class GlowDrivers {
  private readonly cur: number[];
  private readonly fixtureNight: Map<string, boolean>;
  private readonly doorByRef: Map<string, DoorRef>;
  private readonly slotOf: Map<string, number>;
  private readonly roomById: Record<string, { level?: number }>;
  private readonly bound = new Map<string, number>();
  private readonly doorOn = new Set<string>();
  private readonly byMarker = new Map<string, DoorRef>();
  /** The pergola light as its marker gives it, null with no marker for it: then it follows the night. */
  private pergola: number | null = null;

  constructor(
    private readonly drivers: readonly string[],
    private readonly doors: readonly DoorRef[],
    model: HouseModel,
    private readonly storeys: Storeys,
    private readonly sink: DriverSink,
    private readonly bandFade: (band: number) => number,
  ) {
    this.cur = new Array<number>(drivers.length).fill(0);
    this.slotOf = new Map(drivers.map((ref, i) => [ref, i] as const));
    this.fixtureNight = new Map((model.fixtures ?? []).map((f) => [f.id, f.night !== false] as const));
    this.doorByRef = new Map(doors.map((d) => [d.ref, d] as const));
    this.roomById = Object.fromEntries((model.rooms ?? []).map((r) => [r.id, r] as const));
  }

  private doorShown(d: DoorRef): boolean {
    return d.storey <= 0 || this.bandFade(d.storey - 1) >= DOOR_SHOWN;
  }

  private storeyAt(m: OverlayMarker): number {
    if (m.room && this.roomById[m.room]) return levelOf(this.roomById[m.room]!, this.storeys);
    const y = m.pos?.[1] ?? 0;
    const below = this.storeys.list.filter((s) => s.floor <= y + 0.01);
    return below.length ? below.reduce((a, b) => (b.floor > a.floor ? b : a)).index : 0;
  }

  setMarkers(list: readonly OverlayMarker[]): void {
    this.bound.clear();
    this.doorOn.clear();
    this.byMarker.clear();
    this.pergola = null;
    for (const m of list) {
      if (m.role === 'pergola-light') {
        // v1's strength: dimmed it shows from a third up, at level 0 not at all. Several lights: the brightest counts.
        const level = m.state === 'on' ? (m.level ?? 1) : 0;
        this.pergola = Math.max(this.pergola ?? 0, level ? 0.35 + 0.65 * level : 0);
      }
      if (m.fixture) {
        this.bound.set(m.fixture, Math.max(this.bound.get(m.fixture) ?? 0, m.state === 'on' ? (m.level ?? 1) : 0));
      }
      if (m.icon === 'door' && m.state === 'alert' && m.pos) {
        const s = this.storeyAt(m);
        let best: DoorRef | null = null, bd = DOOR_MATCH;
        for (const d of this.doors) {
          if (d.storey !== s) continue;
          const dd = Math.hypot(d.x - m.pos[0], d.z - m.pos[2]);
          if (dd <= bd) { bd = dd; best = d; }
        }
        if (best) {
          this.doorOn.add(best.ref);
          this.byMarker.set(m.id, best);
        }
      }
    }
  }

  /** Ghost point for an alert door marker when its door's storey is shown, else null. */
  ghost(markerId: string): Vec3 | null {
    const d = this.byMarker.get(markerId);
    if (!d || !this.doorShown(d)) return null;
    return d.at;
  }

  /**
   * Whether a door glows or the pergola's own light is on (or still fading): what a still picture of
   * the scene would not show. A lamp a light marker switches does not count, as in v1.
   */
  lit(): boolean {
    return this.drivers.some((ref, i) => this.cur[i]! > 0.01 && (ref.startsWith('door:') || (ref === 'pergola' && this.pergola !== null)));
  }

  /** A door driver's level as drawn now (0 to 1): what the red warning over the door follows. */
  doorLevel(ref: string): number {
    const i = this.slotOf.get(ref);
    return i === undefined ? 0 : this.cur[i]!;
  }

  /** The pergola light's strength as drawn now, or null when no marker gives it (it follows the night). */
  pergolaLight(): number | null {
    const i = this.drivers.indexOf('pergola');
    return this.pergola === null || i < 0 ? null : this.cur[i]!;
  }

  /** Eases every glow driver slot toward its goal; returns true while any slot is still moving. */
  update(dt: number, k: number, night: number): boolean {
    let moving = false;
    const doorStep = Math.max(k, 1 - Math.exp(-dt * DOOR_EASE));
    for (let i = 0; i < this.drivers.length; i++) {
      const ref = this.drivers[i]!, band = bandOfRef(ref);
      let goal = nightGoal(ref, night), step = k;
      if (ref.startsWith('fixture:')) {
        const id = ref.slice('fixture:'.length);
        goal = this.bound.has(id) ? this.bound.get(id)! : this.fixtureNight.get(id) === false ? 0 : night;
      } else if (ref === 'pergola') {
        goal = this.pergola ?? night;
      } else if (ref.startsWith('door:')) {
        const d = this.doorByRef.get(ref);
        goal = d && this.doorOn.has(ref) && this.doorShown(d) ? 1 : 0;
        step = doorStep;
      } else if (band !== null) {
        goal = night * this.bandFade(band);
      }
      // the night and a band ease on their own
      const next = i === 0 || band !== null ? goal : ease(this.cur[i]!, goal, step);
      if (next !== this.cur[i]) {
        this.cur[i] = next;
        this.sink.setDriver?.(i, next);
      }
      if (this.cur[i] !== goal) moving = true;
    }
    return moving;
  }
}
