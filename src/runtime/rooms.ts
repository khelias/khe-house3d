// Per-room tint and night glow state (v1 layers/building.js:856-895): warm from 'on' markers with
// warm !== false (eased to 0.75), hover from the pointer (1), selection from setSelection(id) (1),
// and night glow from the room's brightest 'on' light's level or any marker's glow > 0 times night.
import { ease } from './frame.js';
import type { OverlayMarker } from './overlay.js';

export interface RoomSink {
  setRoomState?(index: number, warm: number, hover: number, selection: number, glow: number): void;
}

interface State { warm: number; hover: number; sel: number; glow: number }

export const WARM_GOAL = 0.75;

export class RoomTints {
  private readonly ids: string[];
  private readonly indexOf: Map<string, number>;
  private readonly cur: State[];
  private warm = new Set<string>();
  private glowing = new Map<string, number>();
  private hovered: number | null = null;
  private selection: string | null = null;

  constructor(rooms: readonly { id: string }[], private readonly sink: RoomSink) {
    this.ids = rooms.map((r) => r.id);
    this.indexOf = new Map(this.ids.map((id, i) => [id, i] as const));
    this.cur = this.ids.map(() => ({ warm: 0, hover: 0, sel: 0, glow: 0 }));
  }

  setMarkers(list: readonly OverlayMarker[]): void {
    const on = list.filter((m) => m.state === 'on' && m.warm !== false && m.room !== undefined && this.indexOf.has(m.room));
    this.warm = new Set(on.map((m) => m.room!));
    this.glowing = new Map();
    const up = (room: string, g: number): void => {
      this.glowing.set(room, Math.max(this.glowing.get(room) ?? 0, g));
    };
    on.filter((m) => m.icon === 'light').forEach((m) => up(m.room!, m.level ?? 1));
    list.forEach((m) => {
      if (m.glow !== undefined && m.glow > 0 && m.room !== undefined && this.indexOf.has(m.room)) up(m.room, m.glow);
    });
  }

  /** Sets the hovered room index (or null); returns true when it changed. */
  setHover(index: number | null): boolean {
    const next = index !== null && index >= 0 && index < this.ids.length ? index : null;
    if (next === this.hovered) return false;
    this.hovered = next;
    return true;
  }

  /** Sets the selected id (a room id selects its floor; any other id or null clears floor selection). */
  setSelection(id: string | null): boolean {
    if (id === this.selection) return false;
    this.selection = id;
    return true;
  }

  /** Eases every room's four channels by step `k` toward its goals; returns true while any room is still moving. */
  update(k: number, night: number): boolean {
    let moving = false;
    for (let i = 0; i < this.ids.length; i++) {
      const id = this.ids[i]!, c = this.cur[i]!;
      const gWarm = this.warm.has(id) ? WARM_GOAL : 0;
      const gHover = this.hovered === i ? 1 : 0;
      const gSel = this.selection === id ? 1 : 0;
      const gGlow = (this.glowing.get(id) ?? 0) * night;
      const nWarm = ease(c.warm, gWarm, k);
      const nHover = ease(c.hover, gHover, k);
      const nSel = ease(c.sel, gSel, k);
      const nGlow = ease(c.glow, gGlow, k);
      const changed = nWarm !== c.warm || nHover !== c.hover || nSel !== c.sel || nGlow !== c.glow;
      c.warm = nWarm;
      c.hover = nHover;
      c.sel = nSel;
      c.glow = nGlow;
      if (changed) this.sink.setRoomState?.(i, c.warm, c.hover, c.sel, c.glow);
      if (c.warm !== gWarm || c.hover !== gHover || c.sel !== gSel || c.glow !== gGlow) moving = true;
    }
    return moving;
  }
}
