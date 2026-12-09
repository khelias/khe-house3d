// Camera view fans (v1 scene/layers/fans.js): a faint 60 degree wedge, 7 m long, on the ground from each device with a look
// direction. v1 takes them from the card's markers, which carry the same `look`; the compiler takes them from the model's
// devices. The fill is a glow at v1's 0.04 and, in the lit themes, which draw no edges, a thin ribbon along the outline at 0.25;
// the wireframe draws the fill's outline as its edges. They are always on (the `on` driver), not the night's.
import { BufferGeometry, Float32BufferAttribute, ShapeGeometry, Shape, Vector2 } from 'three';
import { merge } from '../shapes.js';
import { sink, type LayerBuilder } from './context.js';

const HALF = (30 * Math.PI) / 180, REACH = 7, STEPS = 12, LIFT = 0.04, RIBBON = 0.04, FILL = 0.04, LINE = 0.25;

/** The fan's rim, [x, z] from the device: the apex then 13 points along the arc. */
export function fanPoints(facing: readonly [number, number]): [number, number][] {
  const ang = Math.atan2(facing[1], facing[0]), pts: [number, number][] = [[0, 0]];
  for (let i = 0; i <= STEPS; i++) {
    const t = ang - HALF + (2 * HALF * i) / STEPS;
    pts.push([Math.cos(t) * REACH, Math.sin(t) * REACH]);
  }
  return pts;
}

const tinted = (g: BufferGeometry, level: number): BufferGeometry => {
  const n = g.attributes.position!.count;
  g.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(level), 3));
  // a glow is full at its uv's middle: the whole fan is one flat level
  g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2).fill(0.5), 2));
  return g;
};

export const buildFans: LayerBuilder = (ctx) => {
  const { parts, add } = sink('fans');
  ((ctx.model as { devices?: { pos: readonly number[]; look?: readonly [number, number] }[] }).devices ?? []).forEach((d) => {
    if (!d.look) return;
    const pts = fanPoints(d.look), [px, , pz] = d.pos as [number, number, number];
    const fill = new ShapeGeometry(new Shape(pts.map(([x, z]) => new Vector2(x, z)))).rotateX(Math.PI / 2).translate(px, LIFT, pz);
    add({ role: 'fanFill', geometry: tinted(fill, FILL), group: 'fans', drive: 'on', edges: 'solid', tag: 'fan' });
    // the outline as a ribbon on the ground, RIBBON wide, from the rim's points
    const quad = pts.map(([x, z], i) => {
      const [x2, z2] = pts[(i + 1) % pts.length]!, dx = x2 - x, dz = z2 - z, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * RIBBON / 2, nz = (dx / l) * RIBBON / 2;
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute([x - nx, 0, z - nz, x2 - nx, 0, z2 - nz, x2 + nx, 0, z2 + nz, x - nx, 0, z - nz, x2 + nx, 0, z2 + nz, x + nx, 0, z + nz].map((v, k) => (k % 3 === 0 ? v + px : k % 3 === 1 ? LIFT : v + pz)), 3));
      g.computeVertexNormals();
      return g;
    });
    add({ role: 'fanFill', geometry: tinted(merge(quad), LINE), group: 'fans', drive: 'on', decor: true, tag: 'fan-line' });
  });
  return parts;
};
