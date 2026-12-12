// Open exterior door red glow (v1 scene/layers/doorglow.js): each door or glassdoor opening in an
// exterior wall gets a red pane on both wall faces under the `glow` role with driver
// `door:<wall index>.<opening index>`, and records its DoorRef (with ghost point) on the build
// context so the runtime can drive it from alert door markers and move that marker onto the door.
import { Float32BufferAttribute, PlaneGeometry } from 'three';
import { isExteriorWall } from '../../core/index.js';
import { centred } from '../shapes.js';
import { bandOf, sink, type LayerBuilder } from './context.js';

export const DOOR_INSET = { w: 0.92, h: 0.96 }, DOOR_GLOW_AT = 0.6;
/** How far the red pane stands off each face of the wall. */
export const DOOR_PANE_OUT = 0.03;
// RGB tint that multiplies REAL_COLORS.glow (#ffc27a, linear [1, 0.539, 0.195]) into the vivid alert red, DOOR_RED in materials/finishes.ts
const RED_TINT: readonly [number, number, number] = [1, 0.06, 0.08];

export const buildDoorGlow: LayerBuilder = (ctx) => {
  const { parts, add } = sink('doorglow');
  const walls = ctx.model.walls;
  if (!Array.isArray(walls) || !walls.length) return parts;

  walls.forEach((w, wi) => {
    if (!isExteriorWall(w) || !Array.isArray(w.a) || !Array.isArray(w.b)) return;
    const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1], len = Math.hypot(dx, dz);
    if (!(len > 0)) return;
    const ux = dx / len, uz = dz / len;
    const storey = ctx.levelOf(w);
    const s = ctx.storeys.list[storey] ?? ctx.storeys.list[ctx.storeys.ground]!;
    const band = bandOf(ctx, s.index);
    const turn = Math.atan2(-uz, ux);
    const thick = w.t || 0;

    (w.openings ?? []).forEach((o, oi) => {
      if ((o.kind !== 'door' && o.kind !== 'glassdoor') || !(o.w > 0) || !(o.h > 0)) return;
      const x = w.a[0] + ux * o.c, z = w.a[1] + uz * o.c, y0 = s.floor + (o.sill ?? 0);
      const ref = `door:${wi}.${oi}`;
      ctx.doors.push({ ref, x, z, at: [x, y0 + o.h * DOOR_GLOW_AT, z], storey: s.index, band, w: o.w, h: o.h, y0, turn, t: thick });
      const W = o.w * DOOR_INSET.w, H = o.h * DOOR_INSET.h;
      for (const side of [-1, 1] as const) {
        const geo = centred(new PlaneGeometry(W, H).translate(0, H / 2, side * (thick / 2 + DOOR_PANE_OUT)).rotateY(turn).translate(x, y0, z));
        const n = geo.attributes.position!.count;
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          col[i * 3] = RED_TINT[0];
          col[i * 3 + 1] = RED_TINT[1];
          col[i * 3 + 2] = RED_TINT[2];
        }
        geo.setAttribute('color', new Float32BufferAttribute(col, 3));
        add({ role: 'glow', geometry: geo, band, decor: true, drive: ref, tag: 'doorglow' });
      }
    });
  });
  return parts;
};
