// The gates in the fence line: a post at each end (one where two gates share it) and the leaves as
// bars, closed (v1 scene/layers/gates.js, its lit branch). The drive gate, the one the car's path crosses, has its leaves as
// movers (a sliding leaf by a translation along its slide, a swing leaf by a turn about its hinge); the runtime opens it for the car.
import type { Vec2 } from '../../core/index.js';
import { box } from '../shapes.js';
import { sink, type LayerBuilder } from './context.js';
import { placedBars } from './outdoor-bars.js';

const SLIDE_OFFSET = 0.12; // a sliding leaf runs this far to the lot side of the fence line, past its rails
const yawOf = (dx: number, dz: number): number => Math.atan2(-dz, dx); // the turn round y that takes local +x along (dx, dz)

// segment crossing, for the drive gate: the path's waypoints taken as straight legs, as the model validator takes them
const cross = (o: Vec2, a: Vec2, b: Vec2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const between = (p: Vec2, q: Vec2, a: Vec2, b: Vec2): boolean => Math.min(p[0], q[0]) <= Math.max(a[0], b[0]) && Math.min(a[0], b[0]) <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= Math.max(a[1], b[1]) && Math.min(a[1], b[1]) <= Math.max(p[1], q[1]);
const meets = (p: Vec2, q: Vec2, a: Vec2, b: Vec2): boolean => cross(a, b, p) * cross(a, b, q) <= 0 && cross(p, q, a) * cross(p, q, b) <= 0 && between(p, q, a, b);

/** The index in `site.gates` of the gate the car's path crosses, or -1. */
export const driveGateOf = (gates: readonly { a: Vec2; b: Vec2 }[], path: readonly Vec2[] | undefined): number =>
  path ? gates.findIndex((g) => path.some((p, i) => i > 0 && meets(path[i - 1]!, p, g.a, g.b))) : -1;

export const buildGates: LayerBuilder = (ctx) => {
  const list = ctx.model.site?.gates ?? [];
  const { parts, add } = sink('gates');
  const { lotCx, lotCz } = ctx.frame;
  const seen = new Set<string>();
  const drive = driveGateOf(list, ctx.model.car?.path);
  for (const [gi, g] of list.entries()) {
    const [ax, az] = g.a, [bx, bz] = g.b, w = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / w, uz = (bz - az) / w;
    // the lot side, as the model validator's gate_inward() takes it
    let nx = -uz, nz = ux;
    if ((lotCx - ax) * nx + (lotCz - az) * nz < 0) { nx = -nx; nz = -nz; }
    ([g.a, g.b] as Vec2[]).forEach(([x, z]) => {
      const key = `${x.toFixed(2)},${z.toFixed(2)}`;
      if (seen.has(key)) return;
      seen.add(key);
      add({ role: 'fence', geometry: box([x - 0.05, z - 0.05, x + 0.05, z + 0.05], [0, g.height + 0.1]), cast: true, receive: false, tag: 'post' });
    });
    // v1 setGate(f): a sliding leaf moves f times its width past its slide end, a swing leaf turns f times a quarter towards its opens side
    const side = g.opens === 'out' ? -1 : 1, slideDir = g.slide === 'a' ? -1 : 1;
    let n = 0;
    const leaf = (x: number, z: number, dx: number, dz: number, len: number): void => {
      const id = `gate${gi}.${n++}`, closed = yawOf(dx, dz), turn = yawOf(side * nx, side * nz) - closed;
      if (gi === drive) {
        ctx.movers.push(g.kind === 'sliding'
          ? { id, kind: 'slide', pivot: [x, 0, z], travel: [slideDir * ux * w, slideDir * uz * w], gate: gi }
          : { id, kind: 'swing', pivot: [x, 0, z], turn: Math.atan2(Math.sin(turn), Math.cos(turn)), gate: gi });
      }
      placedBars(len, g.height, x, z, closed).forEach((geometry) => add({ role: 'fence', geometry, cast: true, receive: false, tag: 'bars', ...(gi === drive && { mover: id }) }));
    };
    if (g.kind === 'sliding') leaf(ax + nx * SLIDE_OFFSET, az + nz * SLIDE_OFFSET, ux, uz, w);
    else if (g.kind === 'swing2') {
      leaf(ax, az, ux, uz, w / 2);
      leaf(bx, bz, -ux, -uz, w / 2);
    } else leaf(ax, az, ux, uz, w);
  }
  return parts;
};
