// The pergola: a wall beam on the rect's north edge, posts on the south edge, a beam along each
// module's posts and the louvres at a fixed angle (v1 scene/layers/pergola.js, its lit branch).
// The LED outline and the pools of light are decor in the glow roles; the spot lights are the runtime's (the compiler's anchors).
import { BoxGeometry, Float32BufferAttribute, PlaneGeometry } from 'three';
import { box, centred } from '../shapes.js';
import { sink, type LayerBuilder } from './context.js';

// the pool of light reaches this far past a module's frame, and lies over the terrace deck (v1)
const POOL_SPILL = 2.2, POOL_Y = 0.14, POOL_LIGHT = 0.3;

export const buildPergola: LayerBuilder = (ctx) => {
  const p = ctx.model.site?.pergola;
  const { parts, add } = sink('pergola');
  if (!p) return parts;
  const [x0, z0, x1, z1] = p.rect, Hp = p.height ?? 0, n = p.modules || 1;
  const W = (x1 - x0) / n, D = z1 - z0;
  const role = 'trim';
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
  // each module's warm LED line under its frame, and the pool of light it throws on the terrace
  for (let u = 0; u < n; u++) {
    const lx0 = x0 + u * W + 0.12, lx1 = x0 + (u + 1) * W - 0.12, y = Hp - 0.23, a = z0 + 0.18, b = z1 - 0.2, t = 0.012;
    for (const q of [[lx0, a - t, lx1, a + t], [lx0, b - t, lx1, b + t], [lx0 - t, a, lx0 + t, b], [lx1 - t, a, lx1 + t, b]] as const) {
      add({ role: 'glow', geometry: centred(box(q, [y - t, y + t])), decor: true, drive: 'pergola', tag: 'led' });
    }
    const pool = new PlaneGeometry(W + POOL_SPILL, D + POOL_SPILL).rotateX(-Math.PI / 2).translate(x0 + (u + 0.5) * W, POOL_Y, (z0 + z1) / 2);
    // dimmed to a faint light: the pool's grey shade is its strength
    pool.setAttribute('color', new Float32BufferAttribute(new Float32Array(pool.attributes.position!.count * 3).fill(POOL_LIGHT), 3));
    add({ role: 'glow', geometry: pool, decor: true, drive: 'pergola', tag: 'pool' });
  }
  return parts;
};
