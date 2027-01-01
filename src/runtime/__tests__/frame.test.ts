import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { describe, expect, test } from 'vitest';
import { homeBox } from '../../core/index.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { NEAR, coast, ease, fitNear, frameLoop, frameStep, homeCamera, homeDir, homeView, isTap, releaseVelocity, syncCamera, toScreen, TAP_PX } from '../frame.js';

const model = modelOf('fixture-model.md');

// OrbitControls on a stub canvas: listeners and a style are all it touches outside a gesture
function orbit(aspect = 1.5): { camera: PerspectiveCamera; controls: OrbitControls } {
  const on = { addEventListener() {}, removeEventListener() {} };
  const dom = { ...on, style: {}, getRootNode: () => on, ownerDocument: on } as unknown as HTMLElement;
  const camera = new PerspectiveCamera(38, aspect, 0.1, 500);
  camera.position.set(-10, 12, -30);
  const controls = new OrbitControls(camera, dom);
  controls.target.set(7, 0.3, 6);
  syncCamera(controls, camera);
  return { camera, controls };
}

describe('syncCamera and toScreen', () => {
  test("markers project through this frame's camera, not the last one", () => {
    const { camera, controls } = orbit();
    const pts: [number, number, number][] = [[8.3, 1.1, 2.3], [16.9, 2.3, 6.9], [4.5, 2.5, 11.8]];
    camera.position.applyAxisAngle(new Vector3(0, 1, 0), 0.4);
    controls.update();
    const before = pts.map((p) => toScreen(camera, p, 800, 600)!);
    syncCamera(controls, camera);
    const after = pts.map((p) => toScreen(camera, p, 800, 600)!);
    const ref = new PerspectiveCamera(38, 1.5, 0.1, 500);
    ref.position.copy(camera.position);
    ref.quaternion.copy(camera.quaternion);
    ref.updateMatrixWorld();
    pts.forEach((p, i) => {
      const want = toScreen(ref, p, 800, 600)!;
      expect(Math.hypot(after[i]!.x - want.x, after[i]!.y - want.y)).toBeLessThan(1e-6);
      expect(Math.hypot(before[i]!.x - want.x, before[i]!.y - want.y)).toBeGreaterThan(5);
    });
    expect(toScreen(camera, camera.position.clone().addScaledVector(camera.getWorldDirection(new Vector3()), -5), 800, 600)).toBeNull();
  });
});

describe('fitNear', () => {
  const box = new Box3(new Vector3(-50, -2, -50), new Vector3(60, 15, 60)), target = new Vector3(5, 1, 5);
  const at = (dist: number, el: number, az: number, aspect = 1.5): PerspectiveCamera => {
    const camera = new PerspectiveCamera(21, aspect, NEAR, 930);
    camera.position.copy(target).add(new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist));
    camera.lookAt(target);
    fitNear(camera, box);
    camera.updateMatrixWorld();
    return camera;
  };

  test('from afar, faces a millimetre apart differ in a 24-bit depth', () => {
    const camera = at(132, 0.5, 0.4), step = 2 ** -24;
    const depth = (d: number): number => new Vector3(0, 0, -d).applyMatrix4(camera.projectionMatrix).z / 2;
    expect(depth(132.001) - depth(132)).toBeGreaterThan(2 * step);
    camera.near = NEAR;
    camera.updateProjectionMatrix();
    expect(depth(132.001) - depth(132)).toBeLessThan(step);
  });

  test('nothing in the scene is cut off, from any side, height and distance, in a wide view too', () => {
    const corners = [-50, 60].flatMap((x) => [-2, 15].flatMap((y) => [-50, 60].map((z) => new Vector3(x, y, z))));
    for (const dist of [8, 40, 90, 132, 200]) for (const el of [0.19, 0.5, 1.2]) for (const az of [0, 0.8, 2.4]) {
      const camera = at(dist, el, az, 3);
      for (const c of corners) {
        const p = c.clone().project(camera);
        // in the picture's frame and in front of the camera, so in front of the near plane too
        if (c.clone().applyMatrix4(camera.matrixWorldInverse).z < 0 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1) expect(p.z).toBeGreaterThan(-1);
      }
    }
  });

  test('inside the scene it stays at the nearest', () => {
    expect(at(8, 0.5, 0).near).toBe(NEAR);
  });
});

describe('releaseVelocity and coast', () => {
  test('the rate over the last 80 ms, zero after a hold', () => {
    const s = [0, 20, 40, 60, 80, 100].map((t) => ({ t, az: t * 0.002, polar: 1 - t * 0.001 }));
    const v = releaseVelocity(s, 100);
    expect(v.az).toBeCloseTo(2, 9);
    expect(v.polar).toBeCloseTo(-1, 9);
    expect(releaseVelocity([...s, { t: 220, az: 0.2, polar: 0.9 }], 220)).toEqual({ az: 0, polar: 0 });
    expect(releaseVelocity([{ t: 0, az: Math.PI - 0.05, polar: 1 }, { t: 50, az: -Math.PI + 0.05, polar: 1 }], 50).az).toBeCloseTo(2, 9);
    expect(releaseVelocity([{ t: 0, az: 0, polar: 1 }, { t: 16, az: 1.9, polar: 1 }], 16)).toEqual({ az: 0, polar: 0 });
    const fast = releaseVelocity([{ t: 0, az: 0, polar: 1 }, { t: 40, az: 1.2, polar: 1 }], 40);
    expect(fast.az).toBeCloseTo(4, 9);
    expect(fast.polar).toBe(0);
  });

  test('a coast decays with a 0.35 s time constant, independent of the frame rate', () => {
    const v = { az: 3, polar: -1 };
    const one = coast(v, 0.35);
    expect(one.v.az).toBeCloseTo(3 / Math.E, 9);
    expect(one.v.polar).toBeCloseTo(-1 / Math.E, 9);
    const a = coast(v, 0.1), b = coast(a.v, 0.1), whole = coast(v, 0.2);
    expect(a.d.az + b.d.az).toBeCloseTo(whole.d.az, 12);
    let cur = v, total = 0;
    for (let i = 0; i < 600; i++) {
      const c = coast(cur, 1 / 60);
      total += c.d.az;
      cur = c.v;
    }
    expect(total).toBeCloseTo(3 * 0.35, 6);
  });
});

describe('the home view', () => {
  test('high only on a clearly upright frame, and a smaller margin comes closer', () => {
    const up = (d: Vector3): number => Math.asin(d.y) / (Math.PI / 180);
    expect(up(homeDir(0.5))).toBeCloseTo(40, 9);
    expect(up(homeDir(0.75))).toBeCloseTo(40, 9);
    expect(up(homeDir(0.85))).toBeCloseTo(27, 9);
    expect(up(homeDir(1.6))).toBeCloseTo(27, 9);
    const box = homeBox(model), dir = homeDir(0.85);
    expect(homeView(box, dir, 0.85, 38, 0.04).distance).toBeLessThan(homeView(box, dir, 0.85, 38).distance * 0.95);
  });

  test("homeCamera: homeView along homeDir at the aspect, its distance held in the orbit's limits", () => {
    const box = homeBox(model);
    for (const aspect of [0.75, 1.2, 1.6]) {
      const c = homeCamera(box, aspect, 38, 0.04), dir = homeDir(aspect), h = homeView(box, dir, aspect, 38, 0.04);
      expect(c.aspect).toBe(aspect);
      expect(c.target.distanceTo(h.target)).toBeLessThan(1e-9);
      expect(c.position.distanceTo(h.target.clone().addScaledVector(dir, h.distance))).toBeLessThan(1e-9);
    }
    const near = homeCamera(box, 1.2, 38, 0.04, [0, 5]);
    expect(near.distance).toBe(5);
    expect(near.position.distanceTo(near.target)).toBeCloseTo(5, 9);
  });

  test('the house rooms fit with a margin at every aspect', () => {
    const box = homeBox(model);
    for (const aspect of [0.46, 0.75, 1.33, 2.0]) {
      const dir = homeDir(aspect), { target, distance } = homeView(box, dir, aspect, 38);
      const cam = new PerspectiveCamera(38, aspect, 0.01, 1e5);
      cam.position.copy(target).addScaledVector(dir, distance);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      const [x0, z0, x1, z1, top] = box;
      for (const x of [x0, x1]) for (const y of [0, top]) for (const z of [z0, z1]) {
        const p = new Vector3(x, y, z).project(cam);
        expect(Math.abs(p.x), `aspect ${aspect}`).toBeLessThanOrEqual(1);
        expect(Math.abs(p.y), `aspect ${aspect}`).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('frameStep, ease and the tap threshold', () => {
  test("a step of at most 0.05 s, 0 on a run's first frame, so every ease stays between its ends", () => {
    expect(frameStep(1000, null, false)).toEqual({ dt: 0, k: 0 });
    const { dt, k } = frameStep(1016, 1000, false);
    expect(dt).toBeCloseTo(0.016, 12);
    expect(k).toBeGreaterThan(0);
    expect(k).toBeLessThan(1);
    expect(frameStep(3000, 1000, false).dt).toBe(0.05);
    expect(frameStep(1000, null, true).k).toBe(1);
  });

  test('ease moves towards the goal and snaps close to it', () => {
    expect(ease(0, 1, 0.5)).toBe(0.5);
    expect(ease(0.9995, 1, 0.5)).toBe(1);
    expect(ease(1, 0, 1)).toBe(0);
  });

  test('a pointer within 6 px of where it went down is a tap', () => {
    expect(TAP_PX).toBe(6);
    expect(isTap([10, 10], [13, 14])).toBe(true);
    expect(isTap([10, 10], [17, 10])).toBe(false);
  });
});

describe('frameLoop', () => {
  // a fake requestAnimationFrame: run() fires the callbacks queued before it, as one browser frame
  function fakeRaf(): { schedule: (f: (now: number) => void) => number; cancel: (id: number) => void; run: () => number } {
    let queue = new Map<number, (now: number) => void>(), next = 1, now = 0;
    return {
      schedule: (f) => (queue.set(next, f), next++),
      cancel: (id) => void queue.delete(id),
      run() {
        const due = queue;
        queue = new Map();
        now += 16;
        due.forEach((f) => f(now));
        return due.size;
      },
    };
  }

  test('a step that invalidates, as an orbit does every moving frame, draws once a frame', () => {
    const raf = fakeRaf();
    let moving = 30, idles = 0;
    const loop = frameLoop(() => {
      const more = --moving > 0;
      if (more) loop.invalidate(); // OrbitControls.update() fires 'change' exactly when it moved
      return more;
    }, () => idles++, raf.schedule, raf.cancel);
    loop.start();
    const perFrame: number[] = [];
    for (let i = 0; i < 40; i++) perFrame.push(raf.run());
    expect(perFrame).toEqual([...Array<number>(30).fill(1), ...Array<number>(10).fill(0)]);
    expect(idles).toBe(1);
  });

  test('draws nothing before start, goes idle when nothing moves, and stop cancels the wanted frame', () => {
    const raf = fakeRaf();
    let steps = 0, idles = 0;
    const loop = frameLoop(() => (steps++, false), () => idles++, raf.schedule, raf.cancel);
    loop.invalidate();
    expect(raf.run()).toBe(0);
    loop.start();
    expect(raf.run()).toBe(1);
    expect(raf.run()).toBe(0);
    expect([steps, idles]).toEqual([1, 1]);
    loop.invalidate();
    loop.invalidate();
    expect(raf.run()).toBe(1);
    loop.invalidate();
    loop.stop();
    expect(raf.run()).toBe(0);
    loop.invalidate();
    expect(raf.run()).toBe(0);
  });
});
