// The pergola: a wall beam on the rect's north edge, posts on the south edge, a beam along each
// module's posts and the louvres at a fixed angle (v1 scene/layers/pergola.js, its lit branch).
// The LED outline, the pools of light and the spot lights are M3's.
import { BoxGeometry } from 'three';
import { box } from '../shapes.js';
import { sink, type LayerBuilder } from './context.js';

export const buildPergola: LayerBuilder = (ctx) => {
  const p = ctx.model.site?.pergola;
  const { parts, add } = sink('pergola');
  if (!p) return parts;
  const [x0, z0, x1, z1] = p.rect, Hp = p.height ?? 0, n = p.modules || 1;
  const W = (x1 - x0) / n, D = z1 - z0;
  const role = ctx.finish.trim.role;
  const frame = (rect: [number, number, number, number], y: [number, number], tag: string): void => {
    add({ role, geometry: box(rect, y), cast: true, receive: false, edges: 'solid', tag });
  };
  const posts = Array.from({ length: n + 1 }, (_, i) => x0 + i * W);
  posts.forEach((x) => frame([x - 0.08, z1 - 0.16, x + 0.08, z1], [0, Hp], 'post'));
  frame([x0 - 0.08, z1 - 0.16, x1 + 0.08, z1], [Hp - 0.22, Hp], 'beam');
  frame([x0 - 0.08, z0, x1 + 0.08, z0 + 0.12], [Hp - 0.22, Hp], 'beam');
  posts.forEach((x) => frame([x - 0.08, z0, x + 0.08, z1], [Hp - 0.22, Hp], 'rafter'));
  const slats = Math.floor((D - 0.35) / 0.2) + 1;
  for (let u = 0; u < n; u++) {
    for (let i = 0; i < slats; i++) {
      const geometry = new BoxGeometry(W - 0.18, 0.025, 0.19).rotateX(0.6).translate(x0 + u * W + W / 2, Hp - 0.1, z0 + 0.25 + i * 0.2);
      add({ role, geometry, cast: true, receive: false, edges: 'solid', tag: 'slat' });
    }
  }
  return parts;
};
