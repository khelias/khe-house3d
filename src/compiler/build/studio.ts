// The studio stage's base (v1 house3d.js studioStage): a slab under the house and everything round it that the studio
// builds (the house, a carport, the pergola), its top just under the floor so nothing at the floor fights it, with a
// basement's pit opened through it. The runtime adds the floor and the light.
import { Box3, ExtrudeGeometry, Path, Shape, Vector2, type BufferGeometry } from 'three';
import type { Part } from '../types.js';
import { sink, type BuildContext, type LayerBuilder } from './context.js';
import { box } from '../shapes.js';

/** The engine's studio stage: its base round the house in metres, and how deep it is. */
export const STUDIO_BASE = { margin: 1.2, depth: 0.35, under: 0.003 } as const;

/** The plan box [x0, z0, x1, z1, top] of what the studio builds, from the parts built before the base; null with none. */
export function studioBox(parts: readonly Part[]): readonly [number, number, number, number, number] | null {
  const b = new Box3();
  for (const p of parts) if (p.layer !== 'studio') b.union(new Box3().setFromBufferAttribute(p.geometry.attributes.position as never));
  return b.isEmpty() ? null : [b.min.x, b.min.z, b.max.x, b.max.z, b.max.y];
}

export const buildStudio: LayerBuilder = (ctx: BuildContext) => {
  const { parts, add } = sink('studio');
  const b = studioBox(ctx.built);
  if (!b) return parts;
  const [x0, z0, x1, z1] = b, { margin: m, depth: d, under } = STUDIO_BASE;
  let geometry: BufferGeometry;
  if (ctx.pit.length > 0) {
    // a basement opens its pit through the base; the shape's y is -z, so the turn onto the ground extrudes it upwards
    const shape = new Shape(([[x0 - m, z0 - m], [x1 + m, z0 - m], [x1 + m, z1 + m], [x0 - m, z1 + m]] as const).map((q) => new Vector2(q[0], -q[1])));
    for (const ring of ctx.pit) shape.holes.push(new Path(ring.map((q) => new Vector2(q[0], -q[1]))));
    geometry = new ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -d - under, 0);
    geometry.deleteAttribute('uv');
  } else geometry = box([x0 - m, z0 - m, x1 + m, z1 + m], [-d - under, -under]);
  add({ role: 'studioBase', geometry: geometry.toNonIndexed(), cast: true, receive: true, tag: 'studio-base' });
  return parts;
};
