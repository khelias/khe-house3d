// The camera's flights, Node-safe: where a view stands in the part of the canvas nothing covers, and the
// springs that take the camera there. A flight sent elsewhere on its way keeps its speed, so it turns, not jerks.
import { Vector3, type PerspectiveCamera } from 'three';
import { dirOf, homeDir, homeView, type HomeBox } from './frame.js';

const D2R = Math.PI / 180;

/** What covers the view's edges, CSS pixels: a sheet, a panel, a bar. */
export interface Inset {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

/** A place to fly to. */
export interface FlightGoal {
  /** The box framed ([x0, z0, x1, z1, top, bottom]); the home view's when left out. */
  box?: HomeBox;
  /** Degrees round from the street side towards the west, where the camera stands (the home view's is 25). */
  azimuth: number;
  /** Degrees up from the ground, held within the orbit's limits. */
  elevation: number;
  /** The share of the free part's width and height kept clear round the box, 0 to 0.4 (default: the home view's). */
  margin?: number;
}

/** The free part of a `width` x `height` canvas as a camera of its own: its aspect and lens, and how far its centre is from the canvas's, CSS pixels. */
export interface FreeFrame {
  aspect: number;
  fov: number;
  shift: readonly [number, number];
}

/** At least a fifth of the canvas each way stays free, whatever the inset says. */
const MIN_FREE = 0.2;

export function freeFrame(width: number, height: number, inset: Inset, fov: number): FreeFrame {
  const side = (a: number | undefined, b: number | undefined, size: number): [number, number] => {
    const lo = Math.max(0, a ?? 0), hi = Math.max(0, b ?? 0), k = Math.min(1, (size * (1 - MIN_FREE)) / (lo + hi || 1));
    return [lo * k, hi * k];
  };
  const [left, right] = side(inset.left, inset.right, width), [top, bottom] = side(inset.top, inset.bottom, height);
  const w = width - left - right, h = height - top - bottom;
  return { aspect: w / h, fov: (2 * Math.atan(Math.tan((fov * D2R) / 2) * (h / height))) / D2R, shift: [(left - right) / 2, (top - bottom) / 2] };
}

/** Moves the camera's centre `shift` pixels from the canvas's: projections and rays through the camera follow. */
export function shiftCentre(camera: PerspectiveCamera, width: number, height: number, [x, y]: readonly [number, number]): void {
  if (Math.abs(x) < 0.01 && Math.abs(y) < 0.01) {
    if (camera.view?.enabled) camera.clearViewOffset();
  } else camera.setViewOffset(width, height, -x, -y, width, height);
}

/** The camera round its target: azimuth and elevation in radians, the distance, the target and the centre's shift. */
export interface Pose {
  az: number;
  el: number;
  dist: number;
  target: readonly [number, number, number];
  shift: readonly [number, number];
}

export function poseOf(position: Vector3, target: Vector3, shift: readonly [number, number]): Pose {
  const o = position.clone().sub(target), dist = o.length() || 1;
  return { az: Math.atan2(-o.x, -o.z), el: Math.asin(Math.max(-1, Math.min(1, o.y / dist))), dist, target: [target.x, target.y, target.z], shift };
}

/** The pose that frames `box` along `dir` in the free part, its distance within the orbit's limits. */
export function framePose(box: HomeBox, dir: Vector3, free: FreeFrame, margin: number, [minD, maxD]: readonly [number, number]): Pose {
  const h = homeView(box, dir, free.aspect, free.fov, margin);
  const at = h.target.clone().addScaledVector(dir, Math.min(maxD, Math.max(minD, h.distance)));
  return poseOf(at, h.target, free.shift);
}

/** The pose of a goal, or the home view's for null. */
export function goalPose(goal: FlightGoal | null, home: HomeBox, free: FreeFrame, margin: number, limits: readonly [number, number], minElevation: number): Pose {
  if (!goal) return framePose(home, homeDir(free.aspect), free, margin, limits);
  // straight down has no up: a hair under it keeps the street at the bottom
  const el = Math.min(89.5 * D2R, Math.max(minElevation, goal.elevation * D2R));
  return framePose(goal.box ?? home, dirOf(goal.azimuth * D2R, el), free, Math.min(0.4, Math.max(0, goal.margin ?? margin)), limits);
}

const flat = (p: Pose): number[] => [p.az, p.el, Math.log(p.dist), ...p.target, ...p.shift];
/** How near each channel counts as there: radians, the distance's logarithm, metres, pixels. */
const NEAR = [2e-4, 2e-4, 2e-4, 2e-3, 2e-3, 2e-3, 0.05, 0.05];

/** Critically damped springs, one a channel: no overshoot, and a new goal takes over the speed the last one gave. */
export class Flight {
  private x: number[];
  private v: number[];
  private to: number[];

  constructor(from: Pose, to: Pose, private response: number) {
    this.x = flat(from);
    this.v = this.x.map(() => 0);
    this.to = this.x;
    this.aim(to);
  }

  /** Sends the flight elsewhere, the short way round. */
  aim(to: Pose, response = this.response): void {
    this.response = response;
    this.to = flat(to);
    const turn = 2 * Math.PI, d = this.to[0]! - this.x[0]!;
    this.to[0] = this.x[0]! + d - turn * Math.round(d / turn);
  }

  /** The pose `dt` seconds on, exact at any frame rate; `done` when every channel is there, which is then exactly the goal. */
  step(dt: number): { pose: Pose; done: boolean } {
    const w = (2 * Math.PI) / this.response, f = Math.exp(-w * dt);
    let done = true;
    this.x = this.x.map((x, i) => {
      const d = x - this.to[i]!, c = this.v[i]! + w * d, next = (d + c * dt) * f;
      this.v[i] = (this.v[i]! - w * c * dt) * f;
      if (Math.abs(next) > NEAR[i]! || Math.abs(this.v[i]) > NEAR[i]! * 10) done = false;
      return this.to[i]! + next;
    });
    if (done) this.x = this.to;
    const [az, el, dist, tx, ty, tz, sx, sy] = this.x as [number, number, number, number, number, number, number, number];
    return { pose: { az, el, dist: Math.exp(dist), target: [tx, ty, tz], shift: [sx, sy] }, done };
  }
}
