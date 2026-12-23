import { PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { homeBox } from '../../core/index.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { Flight, freeFrame, goalPose, poseOf, shiftCentre, type FlightGoal, type Inset, type Pose } from '../flight.js';
import { dirOf, homeCamera, toScreen, type HomeBox } from '../frame.js';

const b = homeBox(modelOf('fixture-model.md'));
const HOME: HomeBox = [b[0], b[1], b[2], b[3], b[4]];
const LIMITS = [4, 400] as const, FOV = 21;

function cameraAt(p: Pose, w: number, h: number): PerspectiveCamera {
  const c = new PerspectiveCamera(FOV, w / h, 0.3, 2000), t = new Vector3().fromArray(p.target);
  c.position.copy(t).addScaledVector(dirOf(p.az, p.el), p.dist);
  c.lookAt(t);
  shiftCentre(c, w, h, p.shift);
  c.updateMatrixWorld();
  return c;
}
/** The box's corners on the screen: [left, top, right, bottom]. */
function drawn(c: PerspectiveCamera, [x0, z0, x1, z1, top, bottom = 0]: HomeBox, w: number, h: number): [number, number, number, number] {
  const p = [x0, x1].flatMap((x) => [bottom, top].flatMap((y) => [z0, z1].map((z) => toScreen(c, [x, y, z], w, h)!)));
  return [Math.min(...p.map((q) => q.x)), Math.min(...p.map((q) => q.y)), Math.max(...p.map((q) => q.x)), Math.max(...p.map((q) => q.y))];
}

const CASES: [string, number, number, Inset, FlightGoal | null][] = [
  ['a phone, a sheet over the lower half, from above', 390, 844, { top: 60, bottom: 400 }, { azimuth: 0, elevation: 85 }],
  ['a small phone, home', 375, 667, { bottom: 260 }, null],
  ['the tablet, a panel on the right', 1480, 924, { right: 452, bottom: 80 }, { azimuth: 31, elevation: 44 }],
  ['the tablet from the yard', 1480, 924, { right: 452 }, { azimuth: 206, elevation: 40, box: [2, 8, 12, 20, 3] }],
];

describe('a view beside what covers it', () => {
  test.each(CASES)('%s: the box fills the free part and stays inside it', (_n, w, h, inset, goal) => {
    const free = freeFrame(w, h, inset, FOV), margin = 0.1, pose = goalPose(goal, HOME, free, margin, LIMITS, 0.19);
    const box = goal?.box ?? HOME, r = drawn(cameraAt(pose, w, h), box, w, h);
    const l = inset.left ?? 0, t = inset.top ?? 0, fw = w - l - (inset.right ?? 0), fh = h - t - (inset.bottom ?? 0);
    expect(r[0]).toBeGreaterThanOrEqual(l + fw * margin - 1);
    expect(r[1]).toBeGreaterThanOrEqual(t + fh * margin - 1);
    expect(r[2]).toBeLessThanOrEqual(l + fw * (1 - margin) + 1);
    expect(r[3]).toBeLessThanOrEqual(t + fh * (1 - margin) + 1);
    // as large as it goes, and in the middle
    expect(Math.max((r[2] - r[0]) / fw, (r[3] - r[1]) / fh)).toBeGreaterThan(1 - 2 * margin - 0.01);
    expect(Math.abs((r[0] + r[2]) / 2 - (l + fw / 2))).toBeLessThan(2);
    expect(Math.abs((r[1] + r[3]) / 2 - (t + fh / 2))).toBeLessThan(2);
  });

  test('a ray through a marker meets the marker: taps land under a shifted centre', () => {
    const w = 390, h = 844, pose = goalPose({ azimuth: 10, elevation: 60 }, HOME, freeFrame(w, h, { bottom: 420 }, FOV), 0.1, LIMITS, 0.19);
    const c = cameraAt(pose, w, h), p = new Vector3(6, 1.2, 4), s = toScreen(c, p, w, h)!, ray = new Raycaster();
    ray.setFromCamera(new Vector2((s.x / w) * 2 - 1, -(s.y / h) * 2 + 1), c);
    expect(ray.ray.distanceToPoint(p)).toBeLessThan(1e-3);
  });

  test('nothing over it is the home view, and what covers all leaves a fifth', () => {
    const f = freeFrame(1280, 800, {}, FOV), pose = goalPose(null, HOME, f, 0.15, LIMITS, 0.19), h = homeCamera(HOME, 1.6, FOV, 0.15, LIMITS);
    expect(f).toEqual({ aspect: 1.6, fov: expect.closeTo(FOV, 9) as number, shift: [0, 0] });
    expect(new Vector3().fromArray(pose.target).distanceTo(h.target)).toBeLessThan(1e-9);
    expect(new Vector3().fromArray(pose.target).addScaledVector(dirOf(pose.az, pose.el), pose.dist).distanceTo(h.position)).toBeLessThan(1e-6);
    const c = new PerspectiveCamera(FOV, 1.6);
    shiftCentre(c, 1280, 800, [40, 0]);
    shiftCentre(c, 1280, 800, [0, 0]);
    expect(c.view!.enabled).toBe(false);
    const all = freeFrame(400, 800, { top: 700, bottom: 900 }, FOV);
    expect(all.aspect).toBeCloseTo(400 / 160, 6);
  });

  test('a goal lower than the orbit allows is held at its limit, straight down keeps the street below', () => {
    const f = freeFrame(400, 400, {}, FOV);
    expect(goalPose({ azimuth: 0, elevation: 2 }, HOME, f, 0.1, LIMITS, 0.19).el).toBeCloseTo(0.19, 6);
    const c = cameraAt(goalPose({ azimuth: 0, elevation: 90 }, HOME, f, 0.1, LIMITS, 0.19), 400, 400);
    expect(toScreen(c, [6, 0, HOME[1]], 400, 400)!.y).toBeGreaterThan(toScreen(c, [6, 0, HOME[3]], 400, 400)!.y);
  });
});

describe('a flight', () => {
  const A: Pose = { az: 0.2, el: 0.5, dist: 60, target: [5, 1, 5], shift: [0, 0] }, B: Pose = { az: 2, el: 1.4, dist: 20, target: [8, 1, 9], shift: [0, -200] };
  const run = (f: Flight, dt: number, n: number): { pose: Pose; done: boolean } => { let r = f.step(0); for (let i = 0; i < n; i++) r = f.step(dt); return r; };

  test('starts where the camera is, never overshoots, lands exactly', () => {
    const f = new Flight(A, B, 0.9);
    expect(f.step(0).pose.az).toBeCloseTo(A.az, 9);
    let last = A.az, r = f.step(1 / 60);
    for (let i = 0; i < 300 && !r.done; i++) {
      expect(r.pose.az).toBeGreaterThanOrEqual(last - 1e-9);
      expect(r.pose.az).toBeLessThanOrEqual(B.az + 1e-9);
      last = r.pose.az;
      r = f.step(1 / 60);
    }
    expect(r.done).toBe(true);
    expect(r.pose).toEqual({ ...B, dist: expect.closeTo(20, 9) as number });
  });

  test('is the same at 30 and 120 frames a second', () => {
    const a = run(new Flight(A, B, 0.9), 1 / 30, 12).pose, b2 = run(new Flight(A, B, 0.9), 1 / 120, 48).pose;
    expect(a.az).toBeCloseTo(b2.az, 9);
    expect(a.dist).toBeCloseTo(b2.dist, 9);
  });

  test('sent back on its way it keeps its speed, then turns', () => {
    const f = new Flight(A, B, 0.9), one = 1 / 60;
    const p0 = run(f, one, 14).pose.az, p1 = f.step(one).pose.az;
    f.aim(A);
    const p2 = f.step(one).pose.az;
    expect(p2).toBeGreaterThan(p1);
    expect((p2 - p1) / (p1 - p0)).toBeGreaterThan(0.5);
    let r = f.step(one);
    for (let i = 0; i < 300 && !r.done; i++) r = f.step(one);
    expect(r.pose.az).toBeCloseTo(A.az, 6);
  });

  test('turns the short way round', () => {
    const r = run(new Flight({ ...A, az: 3 }, { ...A, az: -3 }, 0.9), 1 / 60, 10).pose.az;
    expect(r).toBeGreaterThan(3);
  });

  test("poseOf reads a camera's place back", () => {
    const t = new Vector3(3, 1, 4), p = t.clone().addScaledVector(dirOf(0.7, 0.9), 33), q = poseOf(p, t, [1, 2]);
    expect(q.az).toBeCloseTo(0.7, 9);
    expect(q.el).toBeCloseTo(0.9, 9);
    expect(q.dist).toBeCloseTo(33, 9);
  });
});
