// The marker and label overlay over the 3D view: the markers, the room labels and the room
// chips, their DOM and CSS, the collision pass that places them every frame, and the hover and
// tap rectangles. createOverlay() makes one mount's overlay; collide(), inChip(), hitRect(),
// markerClass(), drawnAt() and toScreen() are pure and need no DOM.
//
// The tsconfig has no DOM lib, so the elements are the small structural types below; a real
// HTMLElement and document satisfy them. Nothing touches a global at import time.
import { Vector3, type Camera } from 'three';
import { inRects, polyArea, type Room } from '../core/index.js';

export const OVERLAY_STYLE = `
.h3d-overlay { position: absolute; inset: 0; pointer-events: none; overflow: hidden; touch-action: none; }
.h3d-marker { position: absolute; left: 0; top: 0; pointer-events: none;
  display: flex; align-items: center; justify-content: center; gap: 6px;
  height: 26px; min-width: 26px; padding: 0 9px; box-sizing: border-box; border-radius: 13px;
  border: 0.5px solid rgba(255, 255, 255, 0.22); background: var(--h3d-fill); color: var(--h3d-ink);
  font: 600 12px/1 var(--h3d-ui); font-variant-numeric: tabular-nums; cursor: pointer;
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
  transition: background-color .2s, color .2s; will-change: transform; }
.h3d-marker svg { width: 14px; height: 14px; flex: none; }
.h3d-marker.round { width: 26px; padding: 0; }
.h3d-marker:not(.round):not(.on):not(.alert) svg { display: none; }
.h3d-marker.cam { border-radius: 9px; }
.h3d-marker.on, .h3d-marker.alert { height: 34px; min-width: 34px; padding: 0 12px 0 10px; border-radius: 17px; border-color: rgba(255, 255, 255, 0.6); font-size: 13px; }
.h3d-marker.on.round:not(.dot), .h3d-marker.alert.round:not(.dot) { width: 34px; padding: 0; }
.h3d-marker.on svg, .h3d-marker.alert svg { width: 18px; height: 18px; }
.h3d-marker.on { color: #2b1d00; background: var(--h3d-amber); box-shadow: 0 4px 18px rgba(255, 190, 90, 0.45); }
.h3d-marker.alert { color: #280500; background: var(--h3d-alert); box-shadow: 0 4px 18px rgba(255, 90, 76, 0.5); }
.h3d-marker.off { color: rgba(255, 255, 255, 0.55); border: 1px dashed rgba(255, 255, 255, 0.45); box-shadow: none; }
.h3d-marker.sel { outline: 3px solid var(--h3d-line); outline-offset: 2px; }
.h3d-marker.pulse::after { content: ""; position: absolute; inset: -6px; border-radius: 26px;
  border: 1.5px solid var(--h3d-amber); animation: h3d-ring 1.2s ease-out infinite; }
.h3d-marker.cam.pulse::after { border-radius: 19px; }
.h3d-marker.alert.pulse::after { border-color: var(--h3d-alert); }
.h3d-marker:focus-visible { outline: 2px solid var(--h3d-amber); outline-offset: 2px; }
@keyframes h3d-ring { from { opacity: .9; transform: scale(.85); } to { opacity: 0; transform: scale(1.35); } }
.h3d-marker.hover { box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.4); }
.h3d-marker.ghost, .h3d-marker.ghost.hover { background: transparent; border-color: transparent; color: transparent; box-shadow: none; }
.h3d-marker.ghost > * { visibility: hidden; }
.h3d-marker.ghost::after { content: none; }
.h3d-marker.ghost.sel { outline: none; }
.h3d-marker.ghost:focus-visible { outline: 2px solid var(--h3d-amber); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .h3d-marker.pulse::after { animation: none; opacity: .6; } }
.h3d-label { position: absolute; left: 0; top: 0; padding: 2px 4px; font: 600 13px/1.2 var(--h3d-ui); color: #fff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85), 0 0 8px rgba(0, 0, 0, 0.7); white-space: nowrap; pointer-events: none; will-change: transform; }
.h3d-marker.dot { width: 12px; min-width: 12px; height: 12px; padding: 0; border: 1.5px solid rgba(255, 255, 255, 0.45); border-radius: 6px; font-size: 0; gap: 0; transition: none; }
.h3d-marker.dot > * { display: none; }
.h3d-marker.dot.off { border: 2px dashed rgba(255, 255, 255, 0.45); }
.h3d-marker.dot.pulse::after { inset: -5px; border-radius: 11px; }
.h3d-chip { position: absolute; left: 0; top: 0; pointer-events: none; display: flex; align-items: center; gap: 6px;
  height: 24px; padding: 0 5px; box-sizing: border-box; border: 0; border-radius: 12px; background: none; white-space: nowrap; cursor: pointer;
  color: #fff; font: 600 13px/1 var(--h3d-ui); font-variant-numeric: tabular-nums; will-change: transform;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85), 0 0 8px rgba(0, 0, 0, 0.7); }
.h3d-chip .pt { display: flex; align-items: center; gap: 3px; }
.h3d-chip .nm ~ .pt:not(.on):not(.alert) { opacity: 0.85; }
.h3d-chip svg { width: 15px; height: 15px; flex: none; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.8)); }
.h3d-chip .pt.txt:not(.on):not(.alert) svg { display: none; }
.h3d-chip.on .pt.on { color: var(--h3d-amber); }
.h3d-chip.alert { padding: 0 10px; color: #280500; background: var(--h3d-alert); text-shadow: none; }
.h3d-chip.alert svg { filter: none; }
.h3d-chip.compact .nm, .h3d-chip.compact .pt ~ .pt { display: none; }
.h3d-chip.hover { box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.5); }
@media (prefers-reduced-transparency: reduce) { .h3d-label, .h3d-chip:not(.alert) { border-radius: 12px; background: var(--h3d-fill); } }
.h3d-chip:focus-visible { outline: 2px solid var(--h3d-amber); outline-offset: 2px; }
.h3d.h3d-narrow .h3d-chip .nm { display: none; }
`;

export type Vec3 = readonly [number, number, number];

/** One size of an item: width, height, and an optional offset of its centre. */
export type Size = readonly [w: number, h: number, dx?: number, dy?: number];

export interface Rect {
  id: string;
  /** Centre and size in CSS pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export type MarkerState = 'idle' | 'on' | 'alert' | 'off';

export interface OverlayMarker {
  id: string;
  room?: string | undefined;
  icon?: string | undefined;
  value?: string | number | null | undefined;
  state?: MarkerState | undefined;
  pulse?: boolean | undefined;
  label?: string | undefined;
  stateText?: string | undefined;
  /** Where the marker is drawn when it has a place of its own. */
  at?: Vec3 | undefined;
  /** The device's position, which a view fan keeps. */
  pos?: Vec3 | undefined;
  /** The model's device role: 'pergola-light' drives the pergola's LED line and its light (else they follow the night). */
  role?: string | undefined;
  /** Light brightness 0 to 1 (defaults to 1 while 'on'). */
  level?: number | undefined;
  /** False keeps an 'on' marker from warming its room's floor. */
  warm?: boolean | undefined;
  /** Night glow of the marker's room (> 0 counts in any state, e.g. recent motion). */
  glow?: number | undefined;
  /** Indoor fixture id in model.fixtures driven by this marker. */
  fixture?: string | undefined;
}

export interface ChipPart {
  icon?: string | undefined;
  text?: string | undefined;
  label?: string | undefined;
  state?: MarkerState | undefined;
}

export interface OverlayChip {
  room: string;
  state?: MarkerState | undefined;
  parts?: readonly ChipPart[] | undefined;
  /** The ids of the active markers the chip counts. */
  ids?: readonly string[] | undefined;
}

export interface CollideItem {
  id: string;
  kind: 'alert' | 'marker' | 'chip' | 'name';
  chip?: boolean | undefined;
  keep?: boolean | undefined;
  x: number;
  y: number;
  dist: number;
  was: boolean;
  sizes: readonly Size[];
}

/** The part of an element the overlay uses; an HTMLElement fits. */
export interface OverlayElement {
  className: string;
  title: string;
  type: string;
  innerHTML: string;
  textContent: string | null;
  readonly offsetWidth: number;
  readonly offsetHeight: number;
  readonly clientWidth: number;
  readonly classList: {
    add(...names: string[]): void;
    remove(...names: string[]): void;
    contains(name: string): boolean;
    toggle(name: string, force?: boolean): boolean;
  };
  readonly style: { display: string; opacity: string; transform: string };
  appendChild(child: OverlayElement): unknown;
  remove(): void;
  setAttribute(name: string, value: string): void;
  querySelector(selector: string): OverlayElement | null;
  addEventListener(type: 'click', listener: (ev: { stopPropagation(): void }) => void): void;
  getBoundingClientRect(): { left: number; top: number };
}

export interface PointerLike {
  clientX: number;
  clientY: number;
  pointerType?: string;
}

export interface OverlayDeps {
  camera: Camera;
  /** The view's size in CSS pixels. */
  width(): number;
  height(): number;
  rooms: readonly Room[];
  roomById: Readonly<Record<string, Room>>;
  /** The width under which the view is narrow: a chip drops its room name. */
  narrowBelow: number;
  /** Icon markup for a name; empty for none. */
  icon: (name: string | undefined) => string;
  options?: {
    labels?: (roomId: string) => string | undefined;
    onMarker?: (id: string) => void;
    onRoom?: (id: string | null) => void;
  };
  reduceMotion?: boolean;
  /** Fraction of the roof faded out, 0 (roof on) to 1. */
  roofFade(): number;
  mode(): string;
  selection(): string | null;
  focus(): string | null;
  /** The markers switch. */
  markersOn(): boolean;
  invalidate(): void;
  /** With storeys: the storey shown from inside, the ground storey's index, and a room's storey and floor height. */
  shown?: () => number;
  ground?: number;
  storeyOf?: (room: Room) => number;
  floorOf?: (room: Room) => number;
  /** The point a marker is drawn at as a ghost (an open door's glow), or null; read every frame. */
  ghost?: (id: string) => Vec3 | null;
  /** Defaults to the global document's createElement. */
  createElement?: (tag: 'div' | 'button') => OverlayElement;
  /** Defaults to toScreen(). */
  toScreen?: (camera: Camera, p: Vec3, width: number, height: number, v: Vector3) => { x: number; y: number } | null;
}

export interface Overlay {
  setMarkers(list: readonly OverlayMarker[]): void;
  setRoomChips(list: readonly OverlayChip[] | null | undefined): void;
  /** Redraws the markers after the selection changed. */
  rerender(): void;
  /** The marker or chip under a pointer, as 'm:<id>' or 'c:<room>'. */
  at(ev: PointerLike): string | null;
  hover(key: string | null): void;
  /** Places everything for this frame; true while a fade runs. */
  frame(dt: number): boolean;
  /** Re-measures the chips when the view crosses narrowBelow. */
  resized(narrow: boolean): void;
  dispose(): void;
  readonly count: number;
}

/**
 * hitRect(rects, x, y, pad = 0) -> the id of the rectangle that holds (x, y) grown by pad on
 * every side; of several, the one whose centre is nearest. null for none.
 */
export function hitRect(rects: readonly Rect[], x: number, y: number, pad = 0): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const r of rects) {
    if (Math.abs(x - r.x) > r.w / 2 + pad || Math.abs(y - r.y) > r.h / 2 + pad) continue;
    const d = Math.hypot(x - r.x, y - r.y);
    if (d < bestD) {
      bestD = d;
      best = r.id;
    }
  }
  return best;
}

const sizeAt = (it: CollideItem, i: number): Size => {
  const s = it.sizes[i];
  if (!s) throw new RangeError(`${it.id} has no size ${i}`);
  return s;
};

/**
 * collide(items, pad = 4) -> Map id -> level: the size index each item is drawn at, -1 hidden.
 * Centres are in CSS pixels, dist from the camera, was whether it showed last frame, sizes from
 * the full one down, each optionally moved off the centre by (dx, dy). A chip's sizes are its
 * full form, then its compact form in one or more places; a marker's its full form, then a dot.
 * A chip in alert is kind 'alert' with chip true.
 * Greedy, in passes: alerts (an alert never hides, so it takes its place even over another), a
 * marker at full size, a chip at its first compact size that fits, else its first compact size
 * anyway; every other chip at its first compact size that fits, so a room's summary survives a
 * crowd; markers at full size; each placed chip grown back to full where that fits; the markers
 * that did not fit at their smaller sizes; then a keep marker that still did not fit at its dot
 * even where that overlaps, after every other marker had its try; the rooms' names where nothing
 * else is; what is left hides. Within a
 * pass nearest first, and what showed last frame counts as 15% nearer, so a tie keeps last
 * frame's winner. A size fits when its rectangle, grown by pad, overlaps nothing placed.
 */
export function collide(items: readonly CollideItem[], pad = 4): Map<string, number> {
  const score = (it: CollideItem) => it.dist * (it.was ? 0.85 : 1);
  const of = (kind: CollideItem['kind']) => items.filter((it) => it.kind === kind).sort((a, b) => score(a) - score(b));
  const placed = new Map<string, { x: number; y: number; w: number; h: number }>();
  const out = new Map<string, number>();
  const box = (it: CollideItem, i: number) => {
    const [w, h, dx = 0, dy = 0] = sizeAt(it, i);
    return { x: it.x + dx, y: it.y + dy, w, h };
  };
  const free = (b: { x: number; y: number; w: number; h: number }, self?: string) => {
    for (const [id, r] of placed) {
      if (id !== self && Math.abs(b.x - r.x) * 2 < b.w + r.w + 2 * pad && Math.abs(b.y - r.y) * 2 < b.h + r.h + 2 * pad) return false;
    }
    return true;
  };
  const put = (it: CollideItem, level: number) => {
    placed.set(it.id, box(it, level));
    out.set(it.id, level);
  };
  // the first size in [from, to) that fits
  const fit = (it: CollideItem, from: number, to = it.sizes.length) => {
    for (let i = from; i < to; i++) {
      if (free(box(it, i))) {
        put(it, i);
        return true;
      }
    }
    return false;
  };
  const small = (it: CollideItem) => (it.sizes.length > 1 ? 1 : 0);
  const alerts = of('alert');
  const chips = of('chip');
  const grow = [...alerts.filter((it) => it.chip), ...chips];
  alerts.forEach((it) => {
    if (!it.chip) put(it, 0);
    else if (!fit(it, small(it))) put(it, small(it));
  });
  chips.forEach((it) => {
    if (!fit(it, small(it))) out.set(it.id, -1);
  });
  const late = of('marker').filter((it) => !fit(it, 0, 1));
  grow.forEach((it) => {
    if ((out.get(it.id) ?? -1) > 0 && free(box(it, 0), it.id)) put(it, 0);
  });
  const forced = late.filter((it) => !fit(it, 1));
  forced.forEach((it) => {
    if (it.keep) put(it, 1);
    else out.set(it.id, -1);
  });
  of('name').forEach((it) => {
    if (!fit(it, 0)) out.set(it.id, -1);
  });
  return out;
}

/**
 * Where a marker is drawn: its ghost point (an open door's glow) when given, else its own at,
 * else the device's pos (which a view fan keeps).
 */
export const drawnAt = (m: OverlayMarker, ghostPoint?: Vec3 | null): Vec3 | undefined => ghostPoint ?? m.at ?? m.pos;

const hasValue = (m: OverlayMarker) => m.value !== undefined && m.value !== null && m.value !== '';

/**
 * markerClass(m, selected, ghost) -> a marker's class list: round without a value, its state,
 * pulse, cam for a camera (drawn apart, since its tap opens a picture) and sel while selected; a
 * ghost (an open door drawn as its glow) is not drawn, so it has ghost and no pulse.
 */
export function markerClass(m: OverlayMarker, selected = false, ghost = false): string {
  const c = ['h3d-marker'];
  if (!hasValue(m)) c.push('round');
  if (m.icon === 'camera') c.push('cam');
  if (m.state === 'on' || m.state === 'alert' || m.state === 'off') c.push(m.state);
  if (ghost) c.push('ghost');
  else if (m.pulse) c.push('pulse');
  if (selected) c.push('sel');
  return c.join(' ');
}

// a crowded marker's dot as drawn, and the finger's square whatever is smaller is tapped as
const DOT: Size = [12, 12];
const TAP = 40;

/**
 * inChip(m, chip, focus) -> true when marker m is counted in its room's chip instead of drawn
 * alone. chip is the setRoomChips entry of m's room, or null when that room shows no chip (the
 * roof on). Its room must not be the focused one, and the marker either quiet (neither 'alert'
 * nor 'on') or listed in the chip's ids; an active marker the chip does not count still shows.
 */
export function inChip(m: OverlayMarker, chip: OverlayChip | null | undefined, focus: string | null | undefined): boolean {
  if (!chip || !m.room || chip.room !== m.room || m.room === focus) return false;
  return (m.state !== 'alert' && m.state !== 'on') || (!!chip.ids && chip.ids.includes(m.id));
}

/** The CSS pixels from the top left a world point projects to, or null behind the camera. */
export function toScreen(camera: Camera, p: Vec3, width: number, height: number, v: Vector3 = new Vector3()): { x: number; y: number } | null {
  v.set(p[0], p[1], p[2]);
  v.project(camera);
  if (v.z >= 1) return null;
  return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
}

const esc = (t: unknown): string => String(t).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

interface Placed {
  el: OverlayElement;
  html: string;
  cls: string;
  aria: string;
  size: readonly [number, number] | null;
  shown: boolean;
  disp: string;
  op: number;
  tf: string;
  sx: number;
  sy: number;
  hover: boolean;
  alpha: number;
  level: number;
  /** This frame's projection, null when not a candidate. */
  p: { x: number; y: number } | null;
  /** The roof's fade this item follows. */
  fac: number;
}

interface MarkerRec extends Placed {
  data: OverlayMarker;
  ghost: Vec3 | null;
}

interface ChipRec extends Placed {
  data: OverlayChip;
  compact: readonly [number, number] | null;
  offs: readonly number[];
  /** The stand-in a chip off screen gives its quiet markers. */
  quiet: OverlayChip | null;
}

const NAME_UP = 2.2;
const areaOf = ([x0, z0, x1, z1]: readonly [number, number, number, number]): number => (x1 - x0) * (z1 - z0);

interface LabelRec {
  room: string;
  el: OverlayElement;
  pos: Vector3;
  size: readonly [number, number] | null;
  p: { x: number; y: number } | null;
  shown: boolean;
  disp: string;
  op: number;
  tf: string;
}

const newPlaced = (el: OverlayElement): Placed => ({
  el, html: '', cls: '', aria: '', size: null, shown: false, disp: '', op: -1, tf: '', sx: 0, sy: 0, hover: false, alpha: 0, level: -1, p: null, fac: 1,
});

/**
 * createOverlay(host, deps) -> the overlay of one mount. host is the overlay element (absolutely
 * placed over the view, class h3d-overlay) the items are appended to; its box is the view's.
 * The deps hold what the overlay reads from the viewer, see OverlayDeps. The CSS reads the
 * --h3d-* variables the viewer sets on its root, and the viewer appends OVERLAY_STYLE to its own.
 *
 * With storeys, labels stand on their room's floor, and labels, chips and covered indoor markers
 * show for the shown storey's rooms and for rooms above the ground below it that no room up to it covers. A ghost is not drawn, but kept for keys, taps and the
 * collision pass.
 */
export function createOverlay(host: OverlayElement, deps: OverlayDeps): Overlay {
  const { camera, rooms, roomById, narrowBelow, icon } = deps;
  const options = deps.options ?? {};
  const reduceMotion = deps.reduceMotion ?? false;
  const project = deps.toScreen ?? toScreen;
  const make =
    deps.createElement ??
    ((tag: 'div' | 'button') => (globalThis as unknown as { document: { createElement(t: string): OverlayElement } }).document.createElement(tag));
  const v = new Vector3();
  const ghostOf = deps.ghost ?? (() => null);

  const roomName = (r: Room) => options.labels?.(r.id) || r.name;
  // the house rooms: every room but a paved one (the carport), as homeBox() frames them
  const houseRooms = new Set(rooms.filter((r) => r.floor !== 'paving').map((r) => r.id));
  // each room's corners, at its name's height: a name shows only where its room is drawn wide enough for it
  const roomCorners = new Map<string, readonly Vec3[]>();
  const labels: LabelRec[] = rooms.map((r) => {
    const el = make('div');
    el.className = 'h3d-label';
    el.textContent = roomName(r);
    host.appendChild(el);
    const [x0, z0, x1, z1] = [...r.rects].sort((a, b) => areaOf(b) - areaOf(a))[0] ?? [0, 0, 0, 0];
    const [lx, lz] = r.label ?? [(x0 + x1) / 2, (z0 + z1) / 2];
    // the rectangle the name stands in: a room of several is measured there
    const [cx0, cz0, cx1, cz1] = r.rects.find(([a, b, c, d]) => lx >= a && lx <= c && lz >= b && lz <= d) ?? [x0, z0, x1, z1];
    // near the top of the walls: from above a room is seen through its open top, so its name sits in the middle of that
    const y = (deps.floorOf?.(r) ?? 0) + (houseRooms.has(r.id) ? NAME_UP : 0.05);
    roomCorners.set(r.id, [[cx0, y, cz0], [cx1, y, cz0], [cx1, y, cz1], [cx0, y, cz1]]);
    return { room: r.id, el, pos: new Vector3(lx, y, lz), size: null, p: null, shown: false, disp: '', op: -1, tf: '' };
  });
  const labelPos = new Map(labels.map((l) => [l.room, l.pos]));

  const markers = new Map<string, MarkerRec>();
  const chips = new Map<string, ChipRec>();
  const isIndoor = (m: OverlayMarker) => !!(m.room && roomById[m.room]);
  // a room on the storey shown from inside (the ground's with the roof on), or one below it, not in a basement, that no
  // room up to that storey covers at its name (a garage beside an upper storey); a house of one storey has no other
  const onStorey = (room: string | undefined) => {
    const r = room === undefined ? undefined : roomById[room];
    if (!deps.storeyOf || !deps.shown || !r) return true;
    const storeyOf = deps.storeyOf, own = storeyOf(r), shown = deps.shown();
    if (own === shown) return true;
    const at = labelPos.get(r.id);
    return own < shown && own >= (deps.ground ?? 0) && !!at && !rooms.some((u) => storeyOf(u) > own && storeyOf(u) <= shown && inRects(u.rects, [at.x, at.z], true));
  };

  // a change of class or content can change the size, which is measured again on the next frame
  // that shows the marker (a hidden one measures 0)
  function renderMarker(rec: MarkerRec) {
    const m = rec.data;
    const cls = markerClass(m, deps.selection() === m.id, !!rec.ghost);
    if (rec.cls !== cls) {
      rec.el.className = cls + (rec.hover ? ' hover' : '');
      rec.cls = cls;
      rec.size = null;
    }
    const html = icon(m.icon) + (hasValue(m) ? `<span>${esc(m.value)}</span>` : '');
    if (rec.html !== html) {
      rec.el.innerHTML = html;
      rec.html = html;
      rec.size = null;
    }
    const label = m.label ?? m.id;
    const aria = m.stateText ? `${label}, ${m.stateText}` : label;
    if (rec.aria !== aria) {
      rec.el.setAttribute('aria-label', aria);
      rec.el.title = aria;
      rec.aria = aria;
    }
  }

  // the markers on screen now, as hitRect() takes them; a marker fading in or out under the roof
  // takes taps only once it is mostly there; a ghost is a dot at its glow's centre
  const shownRects = (): Rect[] => {
    const out: Rect[] = [];
    for (const [id, rec] of markers) {
      if (!rec.shown || !rec.size || rec.op < 0.5) continue;
      const [w, h] = rec.level === 1 || rec.ghost ? DOT : rec.size;
      out.push({ id: `m:${id}`, x: rec.sx, y: rec.sy, w, h });
    }
    for (const [room, rec] of chips) {
      if (!rec.shown || !rec.size || rec.op < 0.5) continue;
      const [w, h] = (rec.level >= 1 && rec.compact) || rec.size;
      out.push({ id: `c:${room}`, x: rec.sx, y: rec.sy, w, h });
    }
    return out;
  };

  function setMarkers(list: readonly OverlayMarker[]) {
    const seen = new Set<string>();
    for (const m of list) {
      seen.add(m.id);
      let rec = markers.get(m.id);
      if (!rec) {
        const el = make('button');
        el.type = 'button';
        // markers take no pointer (a drag over one orbits), so this is the keyboard's Enter and Space
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          options.onMarker?.(m.id);
        });
        host.appendChild(el);
        rec = { ...newPlaced(el), data: m, ghost: null };
        markers.set(m.id, rec);
      }
      rec.data = m;
      rec.ghost = ghostOf(m.id);
      renderMarker(rec);
    }
    for (const [id, rec] of markers) {
      if (!seen.has(id)) {
        rec.el.remove();
        markers.delete(id);
      }
    }
    deps.invalidate();
  }

  // room chips: one per house room, at its label's place, in place of the label while the roof is
  // off; a chip's parts are generic { icon, text? }, its state colours the border
  function setRoomChips(list: readonly OverlayChip[] | null | undefined) {
    const seen = new Set<string>();
    for (const c of list ?? []) {
      const room = roomById[c.room];
      if (!room || !houseRooms.has(c.room)) continue;
      seen.add(c.room);
      let rec = chips.get(c.room);
      if (!rec) {
        const el = make('button');
        el.type = 'button';
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          options.onRoom?.(c.room);
        });
        host.appendChild(el);
        rec = { ...newPlaced(el), data: c, compact: null, offs: [0], quiet: null };
        chips.set(c.room, rec);
      }
      rec.data = c;
      const parts = c.parts ?? [];
      const name = roomName(room);
      const cls = `h3d-chip${c.state === 'on' || c.state === 'alert' ? ` ${c.state}` : ''}`;
      if (rec.cls !== cls) {
        rec.el.className = cls + (rec.hover ? ' hover' : '');
        rec.cls = cls;
        rec.size = null;
      }
      const html =
        `<span class="nm">${esc(name)}</span>` +
        parts.map((q) => `<span class="pt${q.state ? ` ${q.state}` : ''}${q.text ? ' txt' : ''}">${icon(q.icon)}${q.text ? `<span>${esc(q.text)}</span>` : ''}</span>`).join('');
      if (rec.html !== html) {
        rec.el.innerHTML = html;
        rec.html = html;
        rec.size = null;
      }
      const aria = [name, ...parts.map((q) => q.label ?? q.text).filter(Boolean)].join(', ');
      if (rec.aria !== aria) {
        rec.el.setAttribute('aria-label', aria);
        rec.aria = aria;
      }
    }
    for (const [room, rec] of chips) {
      if (!seen.has(room)) {
        rec.el.remove();
        chips.delete(room);
      }
    }
    deps.invalidate();
  }

  // the marker or chip under a pointer, in the overlay's CSS pixels, as 'm:<id>' or 'c:<room>';
  // a touch gets a little slack. What is drawn there comes first, then the finger's square round
  // whatever is drawn smaller, which may lie over a neighbour
  function markerAt(ev: PointerLike): string | null {
    const rect = host.getBoundingClientRect();
    const x = ev.clientX - rect.left, y = ev.clientY - rect.top, drawn = shownRects();
    return hitRect(drawn, x, y) ?? hitRect(drawn.map((q) => ({ ...q, w: Math.max(TAP, q.w), h: Math.max(TAP, q.h) })), x, y, ev.pointerType === 'mouse' ? 0 : 6);
  }
  const recOf = (k: string | null): Placed | undefined => (k ? (k.startsWith('m') ? markers : chips).get(k.slice(2)) : undefined);
  let hoverMarker: string | null = null;
  function setHoverMarker(id: string | null) {
    if (id === hoverMarker) return;
    // the hover border keeps the size, so the item stays measured and tappable
    for (const k of [hoverMarker, id]) {
      const rec = recOf(k);
      if (rec) {
        rec.hover = k === id;
        rec.el.classList.toggle('hover', rec.hover);
      }
    }
    hoverMarker = id;
  }

  // the overlay writes a style only when its value changed
  function place(rec: { disp: string; op: number; tf: string }, el: OverlayElement, disp: string, op = 0, tf = '') {
    if (rec.disp !== disp) {
      el.style.display = disp;
      rec.disp = disp;
    }
    if (disp === 'none') return;
    if (rec.op !== op) {
      el.style.opacity = op.toFixed(2);
      rec.op = op;
    }
    if (rec.tf !== tf) {
      el.style.transform = tf;
      rec.tf = tf;
    }
  }
  const translate = (p: { x: number; y: number }) => `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
  // An item is measured once per content change, shown for that read at its current opacity.
  // The full size is read without last frame's dot or compact class, which a content change keeps.
  const measure = (rec: MarkerRec | ChipRec) => {
    if (rec.disp !== '') {
      rec.el.style.display = '';
      rec.disp = '';
    }
    const small = ['dot', 'compact'].filter((c) => rec.el.classList.contains(c));
    small.forEach((c) => rec.el.classList.remove(c));
    const size: readonly [number, number] = [rec.el.offsetWidth, rec.el.offsetHeight];
    rec.size = size;
    // a chip's compact form is its first part alone, in the same padding and border
    if ('compact' in rec) {
      const pt = rec.el.querySelector('.pt');
      rec.compact = pt ? [pt.offsetWidth + size[0] - rec.el.clientWidth + 20, size[1]] : null;
    }
    small.forEach((c) => rec.el.classList.add(c));
  };

  // Which markers and chips are candidates, the collision pass over them, then each one's opacity
  // eased towards shown or hidden (times the roof's fade). True while a fade runs.
  function frame(dt: number): boolean {
    const width = deps.width();
    const height = deps.height();
    const focus = deps.focus();
    const markersOn = deps.markersOn();
    const roofOpen = Math.max(0, 1 - deps.roofFade() * 1.6);
    // chips stand in for their rooms' quiet markers only while the roof is off
    const chipsOn = markersOn && deps.mode() === 'open' && roofOpen > 0.02;
    // a chip off screen still stands in for its quiet markers, but not for the active ones it counts;
    // it reads this frame's rec.p, so the chips are projected before the markers
    const chipOf = (room: string | undefined): OverlayChip | null => {
      const rec = chipsOn && room ? chips.get(room) : undefined;
      if (!rec) return null;
      return rec.p ? rec.data : (rec.quiet ??= { room: rec.data.room });
    };
    // whether a name of w by h has space in its room as drawn: wide enough, and with room to spare
    // around it, so a long thin corridor does not count; never with a corner behind the camera
    const holds = (room: string, [w, h]: readonly [number, number]): boolean => {
      const ps = (roomCorners.get(room) ?? []).map((c) => project(camera, c, width, height, v));
      if (!ps.length || !ps.every((q) => q !== null)) return false;
      const xs = ps.map((q) => q.x);
      return w <= Math.max(...xs) - Math.min(...xs) && polyArea(ps.map((q) => [q.x, q.y] as const)) >= 2 * w * h;
    };
    const narrow = width < narrowBelow;
    const items: CollideItem[] = [];
    for (const [room, rec] of chips) {
      const parts = rec.data.parts ?? [];
      const at = labelPos.get(room);
      const p = at && chipsOn && room !== focus && onStorey(room) && !(narrow && !parts.length) ? project(camera, [at.x, at.y, at.z], width, height, v) : null;
      rec.fac = roofOpen;
      rec.p = p;
      if (!p || !at) continue;
      if (!rec.size) measure(rec);
      const size = rec.size;
      if (!size) continue;
      // a quiet room's chip is only its name, so it follows a label's rule: it shows inside its room
      if (!parts.length && rec.data.state !== 'alert' && rec.data.state !== 'on' && !holds(room, size)) {
        rec.p = null;
        continue;
      }
      // a crowded chip tries its first part alone, at its place, then just above, then just below
      const c = rec.compact;
      const off = size[1] + 6;
      items.push({
        id: `c:${room}`,
        kind: rec.data.state === 'alert' ? 'alert' : 'chip',
        chip: true,
        x: p.x,
        y: p.y,
        dist: camera.position.distanceTo(at),
        was: rec.level >= 0,
        sizes: c ? [size, c, [c[0], c[1], 0, -off], [c[0], c[1], 0, off]] : [size],
      });
      rec.offs = [0, 0, -off, off];
    }
    for (const [id, rec] of markers) {
      const m = rec.data;
      // a ghost turns back into its marker when its glow goes (its storey lifted away)
      const ghost = ghostOf(id);
      const flip = !ghost !== !rec.ghost;
      rec.ghost = ghost;
      if (flip) renderMarker(rec);
      // an alert indoors shows through the roof, so a closed view never hides it
      const covered = isIndoor(m) && m.state !== 'alert';
      const at = drawnAt(m, ghost);
      const visible = at && (markersOn || m.state === 'alert') && !(covered && (roofOpen <= 0.02 || !onStorey(m.room))) && !inChip(m, chipOf(m.room), focus);
      const p = visible ? project(camera, at, width, height, v) : null;
      rec.fac = covered ? roofOpen : 1;
      rec.p = p;
      if (!p || !at) continue;
      if (!rec.size) measure(rec);
      const size = rec.size;
      if (!size) continue;
      items.push({
        id: `m:${id}`,
        kind: m.state === 'alert' ? 'alert' : 'marker',
        x: p.x,
        y: p.y,
        dist: camera.position.distanceTo(v.set(at[0], at[1], at[2])),
        was: rec.level >= 0,
        keep: m.icon === 'camera',
        sizes: [size, DOT],
      });
    }
    for (const l of labels) {
      l.p = narrow || roofOpen < 0.02 || chipOf(l.room) || !onStorey(l.room) ? null : project(camera, [l.pos.x, l.pos.y, l.pos.z], width, height, v);
      if (!l.p) continue;
      if (!l.size) {
        place(l, l.el, '', 0, translate(l.p));
        l.size = [l.el.offsetWidth, l.el.offsetHeight];
      }
      if (holds(l.room, l.size)) items.push({ id: `n:${l.room}`, kind: 'name', x: l.p.x, y: l.p.y, dist: camera.position.distanceTo(l.pos), was: l.shown, sizes: [l.size] });
    }
    const levels = collide(items);
    let fading = false;
    const step = reduceMotion ? 1 : dt / 0.2;
    const apply = (key: string, rec: MarkerRec | ChipRec, smallClass: string) => {
      const level = rec.p ? (levels.get(key) ?? -1) : -1;
      const goal = level >= 0 ? 1 : 0;
      rec.alpha = goal > rec.alpha ? Math.min(goal, rec.alpha + step) : Math.max(goal, rec.alpha - step);
      if (rec.alpha !== goal) fading = true;
      // a hidden item keeps its last place and size while it fades out
      if (level >= 0 && rec.p) {
        rec.level = level;
        rec.sx = rec.p.x;
        rec.sy = rec.p.y + ('offs' in rec ? (rec.offs[level] ?? 0) : 0);
        rec.el.classList.toggle(smallClass, level >= 1);
      } else if (!rec.p || rec.alpha === 0) rec.level = -1;
      const op = Math.round(rec.alpha * rec.fac * 100) / 100;
      rec.shown = level >= 0;
      if (op <= 0) {
        place(rec, rec.el, 'none');
        return;
      }
      place(rec, rec.el, '', op, translate({ x: rec.sx, y: rec.sy }));
    };
    for (const [id, rec] of markers) apply(`m:${id}`, rec, 'dot');
    for (const [room, rec] of chips) apply(`c:${room}`, rec, 'compact');
    for (const l of labels) {
      l.shown = l.p !== null && levels.get(`n:${l.room}`) === 0;
      place(l, l.el, l.shown ? '' : 'none', Math.round(roofOpen * 100) / 100, l.p ? translate(l.p) : '');
    }
    return fading;
  }

  // the chips' sizes are measured again when the view crosses the narrow breakpoint, where a chip
  // drops its room name
  let narrowWas = false;
  function resized(narrow: boolean) {
    if (narrowWas !== narrow) chips.forEach((c) => (c.size = null));
    narrowWas = narrow;
  }

  function dispose() {
    for (const rec of markers.values()) rec.el.remove();
    for (const rec of chips.values()) rec.el.remove();
    for (const l of labels) l.el.remove();
    markers.clear();
    chips.clear();
    labels.length = 0;
    hoverMarker = null;
  }

  return {
    setMarkers,
    setRoomChips,
    resized,
    rerender: () => markers.forEach(renderMarker),
    at: markerAt,
    hover: setHoverMarker,
    frame,
    dispose,
    get count() {
      return markers.size;
    },
  };
}
