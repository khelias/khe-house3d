// Indoor lamps (model.fixtures, v1 scene/layers/fixtures.js): each lamp's body on its storey's band
// in its finish's role, and its caps in the `glow` role, its washes and halos in `halo`, all driven by `fixture:<id>`.
// Decor only (lit themes); nothing casts a shadow.
import { BoxGeometry, BufferAttribute, CylinderGeometry, Float32BufferAttribute, PlaneGeometry, SphereGeometry } from 'three';
import { centred } from '../shapes.js';
import type { MaterialRole } from '../types.js';
import { bandOf, sink, type LayerBuilder } from './context.js';

const FINISH: Record<string, MaterialRole> = { black: 'anthracite', rattan: 'rattan', white: 'white' };
const BACK: Record<string, number> = { wall_updown: 0.09, wall_spot: 0.13 };
const UPDOWN_R = 0.04, UPDOWN_H = 0.16, CAP_R = 0.033, CAP_H = 0.004;
const WASH_W = 0.3, WASH_L = 0.7, WASH_OUT = 0.004;
const PLATE: readonly [number, number, number] = [0.07, 0.12, 0.025];
const ARM_T = 0.015, HEAD_R = 0.045, HEAD_L = 0.1;
const SHADE_H = 0.35, SHADE_W = 0.45, CORD_R = 0.004;
const SPOT_HALO = 0.5, PENDANT_HALO = 1.2, HALO_DROP = 0.08;
const SEGMENTS = 20;
// v1's 0.8 and 0.7 over the `halo` shape's 0.85 centre (v1's textures were full there)
const WASH_STRENGTH = 0.94, HALO_STRENGTH = 0.82;

function dim<T extends { attributes: { position?: unknown }; setAttribute: (name: string, attr: BufferAttribute) => unknown }>(geo: T, strength: number): T {
  const n = (geo.attributes.position as BufferAttribute).count;
  geo.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(strength), 3));
  return geo;
}

function washQuad(h: number, dir: 1 | -1): PlaneGeometry {
  const t = 0.5 + 0.5 * Math.min(1, h / WASH_L);
  const geo = new PlaneGeometry(WASH_W, h);
  const uv = geo.attributes.uv!;
  for (let i = 0; i < uv.count; i++) {
    const isTop = uv.getY(i) > 0.5;
    uv.setY(i, dir > 0 ? (isTop ? t : 0.5) : (isTop ? 0.5 : t));
  }
  geo.translate(0, (dir * h) / 2, 0);
  return dim(geo, WASH_STRENGTH);
}

export const buildFixtures: LayerBuilder = (ctx) => {
  const { parts, add } = sink('fixtures');
  const raw = ctx.model.fixtures;
  if (!Array.isArray(raw) || !raw.length) return parts;

  const armL = BACK.wall_spot! - PLATE[2] - HEAD_R;
  for (const f of raw) {
    const bodyRole = FINISH[f.finish];
    if (!bodyRole || !Array.isArray(f.pos) || f.pos.length !== 3) continue;
    const back = BACK[f.kind];
    if (f.kind !== 'pendant' && !(back && Array.isArray(f.face) && Math.hypot(f.face[0], f.face[1]) > 0)) continue;

    const storey = ctx.storeyOf(f);
    const band = bandOf(ctx, storey);
    const st = ctx.storeys.list[storey] ?? ctx.storeys.list[ctx.storeys.ground]!;
    const [x, y, z] = f.pos;
    const drive = `fixture:${f.id}`;

    if (back && f.face) {
      const n = Math.hypot(f.face[0], f.face[1]), dx = f.face[0] / n, dz = f.face[1] / n;
      const turn = Math.atan2(dx, dz);
      const out = (d: number): readonly [number, number] => [x - dx * (back - d), z - dz * (back - d)];
      if (f.kind === 'wall_updown') {
        add({ role: bodyRole, geometry: new CylinderGeometry(UPDOWN_R, UPDOWN_R, UPDOWN_H, SEGMENTS).translate(x, y, z), band, decor: true, tag: 'fixture' });
        for (const s of [1, -1] as const) {
          add({
            role: 'glow',
            geometry: centred(new CylinderGeometry(CAP_R, CAP_R, CAP_H, SEGMENTS).translate(x, y + s * (UPDOWN_H / 2 + CAP_H / 2), z)),
            band, decor: true, drive, tag: 'cap',
          });
        }
        const [wx, wz] = out(WASH_OUT);
        const top = y + UPDOWN_H / 2, foot = y - UPDOWN_H / 2;
        for (const [dir, at, room] of [[1, top, st.cut - top], [-1, foot, foot - st.floor]] as const) {
          if (room <= 0) continue;
          const h = Math.min(WASH_L, room);
          add({ role: 'halo', geometry: washQuad(h, dir).rotateY(turn).translate(wx, at, wz), band, decor: true, drive, tag: 'wash' });
        }
      } else {
        const [px, pz] = out(PLATE[2] / 2);
        add({ role: bodyRole, geometry: new BoxGeometry(...PLATE).rotateY(turn).translate(px, y, pz), band, decor: true, tag: 'fixture' });
        const [ax, az] = out(PLATE[2] + armL / 2);
        add({ role: bodyRole, geometry: new BoxGeometry(ARM_T, ARM_T, armL).rotateY(turn).translate(ax, y, az), band, decor: true, tag: 'fixture' });
        add({ role: bodyRole, geometry: new CylinderGeometry(HEAD_R, HEAD_R, HEAD_L, SEGMENTS).translate(x, y, z), band, decor: true, tag: 'fixture' });
        add({
          role: 'glow',
          geometry: centred(new CylinderGeometry(HEAD_R * 0.8, HEAD_R * 0.8, CAP_H, SEGMENTS).translate(x, y - HEAD_L / 2 - CAP_H / 2, z)),
          band, decor: true, drive, tag: 'cap',
        });
        add({
          role: 'halo',
          geometry: dim(new PlaneGeometry(SPOT_HALO, SPOT_HALO).rotateX(-Math.PI / 2).translate(x, y - HEAD_L / 2 - HALO_DROP, z), HALO_STRENGTH),
          band, decor: true, drive, tag: 'halo',
        });
      }
    } else {
      const domeAt = (grow: number): SphereGeometry => new SphereGeometry(SHADE_W / 2, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(grow, (grow * SHADE_H) / (SHADE_W / 2), grow).translate(x, y - SHADE_H / 2, z);
      const dome = domeAt(1);
      add({ role: bodyRole, geometry: dome, band, decor: true, tag: 'fixture' });
      // v1 lit the whole shade (its emissive BODY_GLOW): a second dome a hair out, in the lamp's own drive
      add({ role: 'shadeGlow', geometry: domeAt(1.015), band, decor: true, drive, tag: 'body-glow' });
      const top = y + SHADE_H / 2;
      if (st.cut > top) {
        add({ role: 'anthracite', geometry: new CylinderGeometry(CORD_R, CORD_R, st.cut - top, SEGMENTS).translate(x, (top + st.cut) / 2, z), band, decor: true, tag: 'cord' });
      }
      add({ role: 'glow', geometry: centred(new SphereGeometry(0.06, 10, 6).translate(x, y - SHADE_H * 0.25, z)), band, decor: true, drive, tag: 'cap' });
      add({
        role: 'halo',
        geometry: dim(new PlaneGeometry(PENDANT_HALO, PENDANT_HALO).rotateX(-Math.PI / 2).translate(x, y - SHADE_H / 2 - HALO_DROP, z), HALO_STRENGTH),
        band, decor: true, drive, tag: 'halo',
      });
    }
  }
  return parts;
};
