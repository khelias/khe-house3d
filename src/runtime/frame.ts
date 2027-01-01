// The viewer's pure frame helpers, Node-safe: the home view, the camera's sync with OrbitControls,
// the fling and its coast, the frame step. Ported from v1 house3d/house3d.js with its cases.
import { PerspectiveCamera, Vector3, type Box3 } from 'three';

const D2R = Math.PI / 180;

/** A pointer that moves at most this many CSS pixels between down and up is a tap, not a drag. */
export const TAP_PX = 6;

export const isTap = (down: readonly [number, number], up: readonly [number, number]): boolean => Math.hypot(up[0] - down[0], up[1] - down[1]) <= TAP_PX;

/** [x0, z0, x1, z1, top, bottom?], the box the home view frames (`homeBox`'s, from the ground to its top). */
export type HomeBox = readonly [number, number, number, number, number, number?];

/**
 * The unit vector from the orbit target to the home view's camera. The model's z runs away from the
 * street, so the home view looks in from -z, 25 degrees round to the west, low like a passer-by; 40
 * degrees up on a clearly upright screen (below 0.8 wide over high), where a low view leaves the house small.
 */
export function homeDir(aspect: number): Vector3 {
  return dirOf(25 * D2R, (aspect < 0.8 ? 40 : 27) * D2R);
}

/** The unit direction from the target to a camera `az` round from the street side towards the west and `el` up, radians. */
export const dirOf = (az: number, el: number): Vector3 => new Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));

/**
 * The orbit target and the distance along `dir` (unit, target to camera) at which every corner of the box
 * projects inside the viewport, `margin` of its width and height clear of each edge. The projected box is
 * centred, and the target slid along the view line to 0.3 of the way from the box's bottom to its top.
 */
export function homeView(box: HomeBox, dir: Vector3, aspect: number, fov: number, margin = 0.12): { target: Vector3; distance: number } {
  const [x0, z0, x1, z1, top, bottom = 0] = box;
  const corners: Vector3[] = [];
  for (const x of [x0, x1]) for (const y of [bottom, top]) for (const z of [z0, z1]) corners.push(new Vector3(x, y, z));
  const cam = new PerspectiveCamera(fov, aspect, 0.01, 1e5), v = new Vector3();
  const lift = bottom + (top - bottom) * 0.3, target = new Vector3((x0 + x1) / 2, lift, (z0 + z1) / 2);
  const extent = (d: number): [number, number, number, number] | null => {
    cam.position.copy(target).addScaledVector(dir, d);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of corners) {
      v.copy(c).project(cam);
      if (v.z >= 1 || v.z <= -1) return null;
      b[0] = Math.min(b[0], v.x); b[1] = Math.min(b[1], v.y); b[2] = Math.max(b[2], v.x); b[3] = Math.max(b[3], v.y);
    }
    return b;
  };
  const lim = 1 - 2 * margin, fits = (b: ReturnType<typeof extent>): boolean => b !== null && b[0] >= -lim && b[2] <= lim && b[1] >= -lim && b[3] <= lim;
  const size = Math.hypot(x1 - x0, z1 - z0, top);
  let d = size;
  for (let pass = 0; pass < 4; pass++) {
    let lo = size * 0.05, hi = size * 50;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (fits(extent(mid))) hi = mid;
      else lo = mid;
    }
    d = hi;
    const b = extent(d);
    if (!b) break;
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    if (Math.abs(cx) < 1e-3 && Math.abs(cy) < 1e-3) break;
    // move the target by the projected box's offset in the camera's plane, then back along the view
    // line (which changes nothing on screen) to the lift height
    const halfH = d * Math.tan((fov * D2R) / 2), halfW = halfH * aspect;
    target.addScaledVector(v.setFromMatrixColumn(cam.matrixWorld, 0), cx * halfW);
    target.addScaledVector(v.setFromMatrixColumn(cam.matrixWorld, 1), cy * halfH);
    target.addScaledVector(dir, (lift - target.y) / dir.y);
  }
  return { target, distance: d };
}

/** The home view's camera for an aspect: `homeView` along `homeDir`, its distance held within the orbit's limits. */
export function homeCamera(box: HomeBox, aspect: number, fov: number, margin: number, [minD, maxD]: readonly [number, number] = [0, Infinity]): { aspect: number; dir: Vector3; target: Vector3; distance: number; position: Vector3 } {
  const dir = homeDir(aspect), h = homeView(box, dir, aspect, fov, margin);
  const distance = Math.min(maxD, Math.max(minD, h.distance));
  return { aspect, dir, target: h.target, distance, position: h.target.clone().addScaledVector(dir, distance) };
}

/**
 * What `controls.update()` returned, with the camera's world matrices refreshed: update() ends in lookAt,
 * which refreshes the world matrix before it sets the new rotation, so a projection straight after it
 * would use the previous frame's rotation and the markers would trail the view by a frame.
 */
export function syncCamera(controls: { update(): unknown }, camera: { updateMatrixWorld(): void }): unknown {
  const moved = controls.update();
  camera.updateMatrixWorld();
  return moved;
}

/** The camera's nearest drawn distance when it stands in the scene or close to it, metres. */
export const NEAR = 0.3;
// the nearest thing may stand at the picture's edge, where its depth along the view is less than its distance
const NEAR_SHARE = 0.4;

/**
 * Sets where the camera starts to draw for a scene within `box`. Depth is finest near that plane: 130 m away, started at
 * 0.3 m, it cannot tell faces 3 mm apart, so a corner's cladding a millimetre proud of the wall's flickers as the view
 * turns. So it starts as far out as nothing can stand.
 */
export function fitNear(camera: PerspectiveCamera, box: Box3): void {
  const near = Math.max(NEAR, box.distanceToPoint(camera.position) * NEAR_SHARE);
  if (near === camera.near) return;
  camera.near = near;
  camera.updateProjectionMatrix();
}

/** CSS pixels from the top left of a world point, or null behind the camera. */
export function toScreen(camera: PerspectiveCamera, p: readonly [number, number, number] | Vector3, width: number, height: number, v = new Vector3()): { x: number; y: number } | null {
  if (Array.isArray(p)) v.set(p[0] as number, p[1] as number, p[2] as number);
  else v.copy(p as Vector3);
  v.project(camera);
  if (v.z >= 1) return null;
  return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
}

export interface Sample { t: number; az: number; polar: number }

/**
 * The camera's azimuth and polar rate in radians per second over the last `win` ms of samples (t in ms,
 * oldest first, the release itself the last), at most `max`. Fewer than two samples in the window, or
 * samples spanning under 30 ms (a jump, not a flick), give zero.
 */
export function releaseVelocity(samples: readonly Sample[], now: number, win = 80, max = 4): { az: number; polar: number } {
  const recent = samples.filter((s) => now - s.t <= win);
  if (recent.length < 2) return { az: 0, polar: 0 };
  const a = recent[0] as Sample, b = recent[recent.length - 1] as Sample, dt = (b.t - a.t) / 1000;
  if (dt < 0.03) return { az: 0, polar: 0 };
  let daz = b.az - a.az;
  if (daz > Math.PI) daz -= 2 * Math.PI;
  else if (daz < -Math.PI) daz += 2 * Math.PI;
  const v = { az: daz / dt, polar: (b.polar - a.polar) / dt }, f = Math.min(1, max / (Math.hypot(v.az, v.polar) || 1));
  return { az: v.az * f, polar: v.polar * f };
}

/** The turn over the next `dt` seconds of a coast at velocity `v` decaying with time constant `tau`, and the velocity after it; the turn is the decay's integral, so it does not depend on the frame rate. */
export function coast(v: { az: number; polar: number }, dt: number, tau = 0.35): { d: { az: number; polar: number }; v: { az: number; polar: number } } {
  const f = Math.exp(-dt / tau), s = tau * (1 - f);
  return { d: { az: v.az * s, polar: v.polar * s }, v: { az: v.az * f, polar: v.polar * f } };
}

/**
 * A frame's step in seconds from the frame before it, at most 0.05, and the easing step every ease takes.
 * `last` is null on the first frame of a run of the loop, which steps 0: requestAnimationFrame's time can
 * lie before a performance.now() taken when the run was scheduled, and a negative step would push every
 * eased value past its goal.
 */
export function frameStep(now: number, last: number | null, reduceMotion: boolean): { dt: number; k: number } {
  const dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000);
  return { dt, k: reduceMotion ? 1 : 1 - Math.exp(-dt * 4.2) };
}

/** An on-demand frame loop: `invalidate()` asks for a frame, `step` draws one and says whether to keep going. */
export interface FrameLoop {
  invalidate(): void;
  /** Lets invalidate() schedule frames (none are drawn before it) and asks for the first one. */
  start(): void;
  stop(): void;
}

/**
 * At most one frame is ever scheduled: a step that invalidates (OrbitControls' update() fires 'change',
 * a quality level changes) finds its frame already asked for, rather than adding a second callback that
 * would double the draws on every moving frame. `idle` runs after the last frame of a run.
 */
export function frameLoop(
  step: (now: number) => boolean,
  idle: () => void,
  schedule: (f: (now: number) => void) => number = requestAnimationFrame,
  cancel: (id: number) => void = cancelAnimationFrame,
): FrameLoop {
  let id = 0, running = false;
  function frame(now: number): void {
    id = 0;
    const more = step(now);
    if (!running) return;
    if (more) loop.invalidate();
    else if (!id) idle();
  }
  const loop: FrameLoop = {
    invalidate() {
      if (running && !id) id = schedule(frame);
    },
    start() {
      running = true;
      loop.invalidate();
    },
    stop() {
      running = false;
      if (id) cancel(id);
      id = 0;
    },
  };
  return loop;
}

/** Ease `cur` towards `to` by the step `k` (0..1), snapping when within `eps`. */
export function ease(cur: number, to: number, k: number, eps = 0.002): number {
  return Math.abs(to - cur) <= eps ? to : cur + (to - cur) * k;
}
