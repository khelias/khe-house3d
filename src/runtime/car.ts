// The car and the drive gate in motion (v1 scene/layers/car.js): setCar('away' | 'parked' | 'arrive') puts the car out of sight,
// at the path's end, or drives it in: the gate opens (GATE_S, smoothstep), the car waits for it, eases `1-(1-t)^2` along the
// path over 3 to 6 seconds, and the gate closes once the car is through or at the end. The compiler put every piece in a mover
// (geometry in world space at the parked pose, the identity there); this sets their matrices. It runs on the frame's `dt`, not
// the clock, so a drive begun in a hidden page waits to be seen. `arrive` is `parked` with reduced motion or with the car's layer off.
import { Matrix4, Vector3 } from 'three';
import { carCurve, carPose, driveGateOf, type CompiledScene, type Mover } from '../compiler/index.js';
import type { HouseModel } from '../core/index.js';

export const GATE_S = 1.2;
const CAR_CLEARANCE = 0.3;
/** A sliding leaf runs this far to the lot side of the fence line (gates.ts). */
const SLIDE_OFFSET = 0.12;
export type CarState = 'away' | 'parked' | 'driving';

export interface CarScene {
  setMover(id: string, matrix: Matrix4): boolean;
  setGroup(id: 'car', on: boolean): void;
}

const smooth = (s: number): number => s * s * (3 - 2 * s);

export class CarRig {
  state: CarState = 'away';
  private on = true;
  private readonly curve;
  private readonly length: number;
  private readonly rest: Matrix4;
  private readonly restInverse: Matrix4;
  private leaves: Mover[];
  private gate: { a: readonly [number, number]; nx: number; nz: number; sweepIn: number } | null;
  private gateF = 0;
  private gateRun: { from: number; to: number; elapsed: number } | null = null;
  private drive: { elapsed: number; dur: number; wait: number; closing: boolean } | null = null;
  private pose = { x: 0, z: 0, yaw: 0 };
  readonly halfLength: number;

  constructor(private readonly model: HouseModel, compiled: CompiledScene, private readonly scene: CarScene) {
    const car = model.car!;
    this.curve = carCurve(car.path);
    this.length = this.curve.getLength();
    this.halfLength = car.profile.length / 2;
    const end = carPose(this.curve, 1);
    this.rest = new Matrix4().makeRotationY(end.yaw).premultiply(new Matrix4().makeTranslation(end.x, 0, end.z));
    this.restInverse = this.rest.clone().invert();
    this.pose = end;
    this.leaves = [];
    const gates = model.site?.gates ?? [], gi = driveGateOf(gates, car.path), g = gates[gi];
    this.gate = null;
    if (g) {
      this.gate = { a: g.a, nx: 0, nz: 1, sweepIn: 0 };
      this.leaves = compiled.movers.filter((m) => m.kind !== 'car' && m.gate === gi);
    }
    this.setGate(0);
    this.place(1);
    scene.setGroup('car', false);
  }

  /** Where the lot's centre lies fixes which side of the gate line is inward; the viewer passes it once. */
  setLot(lotCx: number, lotCz: number): void {
    const g = (this.model.site?.gates ?? [])[driveGateOf(this.model.site?.gates ?? [], this.model.car!.path)];
    if (!this.gate || !g) return;
    const [ax, az] = g.a, [bx, bz] = g.b, w = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / w, uz = (bz - az) / w;
    let nx = -uz, nz = ux;
    if ((lotCx - ax) * nx + (lotCz - az) * nz < 0) { nx = -nx; nz = -nz; }
    const side = g.opens === 'out' ? -1 : 1;
    // the car's tail is past the gate line by the leaves' inward sweep and a margin
    const sweepIn = g.kind === 'sliding' ? SLIDE_OFFSET : g.kind === 'swing2' ? (side > 0 ? w / 2 : 0) : side > 0 ? w : 0;
    Object.assign(this.gate, { nx, nz, sweepIn });
  }

  /** True while the car drives or the gate moves. */
  get live(): boolean {
    return this.drive !== null || this.gateRun !== null;
  }

  /** The car's foot, for a marker or a screen position. */
  get position(): readonly [number, number] {
    return [this.pose.x, this.pose.z];
  }

  private setGate(f: number): void {
    this.gateF = f;
    for (const m of this.leaves) {
      const mat = new Matrix4();
      if (m.kind === 'slide' && m.travel) mat.makeTranslation(m.travel[0] * f, 0, m.travel[1] * f);
      else if (m.kind === 'swing' && m.turn !== undefined) {
        const [px, , pz] = m.pivot;
        mat.makeTranslation(-px, 0, -pz).premultiply(new Matrix4().makeRotationY(m.turn * f)).premultiply(new Matrix4().makeTranslation(px, 0, pz));
      }
      this.scene.setMover(m.id, mat);
    }
  }

  private place(u: number): void {
    this.pose = carPose(this.curve, u);
    const m = new Matrix4().makeRotationY(this.pose.yaw).premultiply(new Matrix4().makeTranslation(this.pose.x, 0, this.pose.z)).multiply(this.restInverse);
    this.scene.setMover('car', m);
  }

  private gateTo(to: number): void {
    if (this.leaves.length) this.gateRun = { from: this.gateF, to, elapsed: 0 };
  }

  private gateNow(f: number): void {
    this.gateRun = null;
    this.setGate(f);
  }

  private through(): boolean {
    const g = this.gate;
    if (!g) return true;
    const tx = this.pose.x - Math.cos(this.pose.yaw) * this.halfLength, tz = this.pose.z + Math.sin(this.pose.yaw) * this.halfLength;
    return (tx - g.a[0]) * g.nx + (tz - g.a[1]) * g.nz >= g.sweepIn + CAR_CLEARANCE;
  }

  setCar(state: 'away' | 'parked' | 'arrive', reduceMotion: boolean): void {
    let to = state;
    if (to === 'arrive' && (reduceMotion || !this.on)) to = 'parked';
    if (to === 'arrive') {
      this.drive = { elapsed: 0, dur: Math.min(6, Math.max(3, this.length / 3.2)), wait: this.leaves.length ? GATE_S : 0, closing: false };
      this.gateTo(1);
      this.place(0);
      this.state = 'driving';
    } else if (to === 'parked') {
      this.drive = null;
      this.gateNow(0);
      this.place(1);
      this.state = 'parked';
    } else {
      this.drive = null;
      this.gateNow(0);
      this.state = 'away';
    }
    this.scene.setGroup('car', this.on && this.state !== 'away');
  }

  /** The car's layer: off hides it and ends a drive parked with the gate closed; on shows it as it is. */
  setOn(on: boolean): void {
    this.on = on;
    if (!on && this.drive) { this.drive = null; this.place(1); this.state = 'parked'; this.gateNow(0); }
    this.scene.setGroup('car', on && this.state !== 'away');
  }

  /** One frame of the drive and the gate by `dt` seconds; true while either moves. */
  update(dt: number): boolean {
    let moving = false;
    const d = this.drive;
    if (d) {
      let step = Math.max(0, dt);
      if (d.wait > 0) { const w = Math.min(d.wait, step); d.wait -= w; step -= w; }
      d.elapsed += step;
      const t = Math.min(1, d.elapsed / d.dur);
      this.place(1 - (1 - t) * (1 - t));
      moving = true;
      // the close runs on its own clock from here, so the end of the drive does not cut it short
      if (this.leaves.length && !d.closing && (t >= 1 || this.through())) { d.closing = true; this.gateTo(0); }
      if (t >= 1) { this.drive = null; this.state = 'parked'; }
    }
    const run = this.gateRun;
    if (run) {
      run.elapsed += Math.max(0, dt);
      const s = Math.min(1, run.elapsed / GATE_S);
      this.setGate(run.from + (run.to - run.from) * smooth(s));
      moving = true;
      if (s >= 1) this.gateRun = null;
    }
    return moving;
  }

  /** The point the car's marker or label sits at: its foot lifted to half its height, in world metres. */
  anchor(): Vector3 {
    return new Vector3(this.pose.x, this.model.car!.profile.height / 2, this.pose.z);
  }
}
