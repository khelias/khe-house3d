// The gates in the fence line: a post at each end (one where two gates share it) and the leaves as
// bars, closed (v1 scene/layers/gates.js, its lit branch). Moving them is M3's.
import type { Vec2 } from '../../core/index.js';
import { box } from '../shapes.js';
import { sink, type LayerBuilder } from './context.js';
import { placedBars } from './outdoor-bars.js';

const SLIDE_OFFSET = 0.12; // a sliding leaf runs this far to the lot side of the fence line, past its rails
const yawOf = (dx: number, dz: number): number => Math.atan2(-dz, dx); // the turn round y that takes local +x along (dx, dz)

export const buildGates: LayerBuilder = (ctx) => {
  const list = ctx.model.site?.gates ?? [];
  const { parts, add } = sink('gates');
  const { lotCx, lotCz } = ctx.frame;
  const seen = new Set<string>();
  for (const g of list) {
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
    const leaf = (x: number, z: number, dx: number, dz: number, len: number): void => {
      placedBars(len, g.height, x, z, yawOf(dx, dz)).forEach((geometry) => add({ role: 'fence', geometry, cast: true, receive: false, tag: 'bars' }));
    };
    if (g.kind === 'sliding') leaf(ax + nx * SLIDE_OFFSET, az + nz * SLIDE_OFFSET, ux, uz, w);
    else if (g.kind === 'swing2') {
      leaf(ax, az, ux, uz, w / 2);
      leaf(bx, bz, -ux, -uz, w / 2);
    } else leaf(ax, az, ux, uz, w);
  }
  return parts;
};
