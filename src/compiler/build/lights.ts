// Outdoor luminaires (site.lights) and lamp-post heads (site.props lamp_post, v1 scene/layers/lights.js):
// bodies in the `frame` role, every glow (lenses, outward halos as wall-facing quads, ground pools,
// up/down facade washes clipped to the roof underside, lamp-post head sleeves) in the `glow`, `halo`
// (halos and pools) and `beam` (washes) roles on the `'night'` driver. Decor only (drawn by lit themes); no real-time lights.
import { BoxGeometry, BufferAttribute, CircleGeometry, CylinderGeometry, Float32BufferAttribute, PlaneGeometry } from 'three';
import { isExteriorWall, type HouseModel, type RoofFrame } from '../../core/index.js';
import { centred } from '../shapes.js';
import { sink, type LayerBuilder } from './context.js';
import { floorAt, slabsOf } from './outdoor-slabs.js';

const DISC_R = 0.12, DISC_H = 0.03;
const BOX: readonly [number, number, number] = [0.10, 0.16, 0.09];
const LENS: readonly [number, number, number] = [0.08, 0.008, 0.07];
const HALO = 0.52, WALL_HALO = 0.85;
const POOL_Y = 0.14;
const POOL = 4.6, WALL_POOL = 4.2;
const CONE_L = 2.1, CONE_W = 2.8, CONE_UP_MAX = 1.5, CONE_OFF = 0.014;
const HALO_STRENGTH = 0.34, WALL_HALO_STRENGTH = 0.30, POOL_STRENGTH = 0.24, WALL_POOL_STRENGTH = 0.10, CONE_STRENGTH = 0.78;
// lamp-post head dimensions matching buildProps (props.ts)
const LAMP_HEAD_Y = 2.15, LAMP_HEAD_R = 0.26, LAMP_HEAD_H = 0.14;

function dim<T extends { attributes: { position?: unknown }; setAttribute: (name: string, attr: BufferAttribute) => unknown }>(geo: T, strength: number): T {
  const n = (geo.attributes.position as BufferAttribute).count;
  geo.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(strength), 3));
  return geo;
}

/** A wall wash quad from y = 0 to y = dir * h, width CONE_W, its v 0 at the fixture exit and h / CONE_L (at most 1) at the far end, so a wash the roof or ground cuts short is the cone cut off, not squeezed. */
function washPlane(h: number, dir: 1 | -1): PlaneGeometry {
  const t = Math.min(1, h / CONE_L);
  const geo = new PlaneGeometry(CONE_W, h);
  const uv = geo.attributes.uv!;
  for (let i = 0; i < uv.count; i++) {
    const isTop = uv.getY(i) > 0.5;
    uv.setY(i, dir > 0 ? (isTop ? t : 0) : (isTop ? 0 : t));
  }
  geo.translate(0, (dir * h) / 2, 0);
  return dim(geo, CONE_STRENGTH);
}

function wallTopAt(model: HouseModel, roof: RoofFrame, x: number, y: number, z: number, dx: number, dz: number, fallback: number): number {
  if (!Array.isArray(model.walls)) return fallback;
  const px = x - dx * 0.2, pz = z - dz * 0.2;
  let bestTop = -Infinity;
  for (const w of model.walls) {
    if (!w || !w.a || !w.b || !isExteriorWall(w)) continue;
    if (typeof w.top === 'string' && !(w.top in roof.fns)) continue;
    const ax = w.a[0], az = w.a[1], bx = w.b[0], bz = w.b[1];
    const vx = bx - ax, vz = bz - az, len = Math.hypot(vx, vz);
    if (len < 1e-6 || Math.abs((vx * dx + vz * dz) / len) > 0.3) continue;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (len * len)));
    const dist = Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
    if (dist > 0.45) continue;
    const top = roof.topFn(w.top)(x, z);
    if (Number.isFinite(top) && top > y && top > bestTop) bestTop = top;
  }
  return bestTop > -Infinity ? bestTop : fallback;
}

export const buildLights: LayerBuilder = (ctx) => {
  const { parts, add } = sink('lights');
  const site = ctx.model.site;
  const slabs = slabsOf(site);
  const lampHeads = (site.props ?? [])
    .filter((p) => p.kind === 'lamp_post' && Array.isArray(p.at))
    .map((p) => {
      const at = p.at;
      return { kind: 'lamp' as const, pos: [at[0], floorAt(slabs, at) + LAMP_HEAD_Y, at[1]] as const, r: LAMP_HEAD_R, h: LAMP_HEAD_H };
    });
  const siteLights = Array.isArray(site.lights) ? site.lights : [];
  if (!siteLights.length && !lampHeads.length) return parts;

  for (const l of siteLights) {
    const [x, y, z] = l.pos;
    if (l.kind === 'wall') {
      if (!Array.isArray(l.face) || l.face.length < 2) continue;
      const n = Math.hypot(l.face[0], l.face[1]);
      if (!(n > 1e-6)) continue;
      const dx = l.face[0] / n, dz = l.face[1] / n;
      const turn = Math.atan2(dx, dz);
      const bx = x + (dx * BOX[2]) / 2, bz = z + (dz * BOX[2]) / 2;
      add({ role: 'frame', geometry: new BoxGeometry(...BOX).rotateY(turn).translate(bx, y, bz), decor: true, tag: 'fixture' });
      for (const s of [-1, 1] as const) {
        add({
          role: 'glow',
          geometry: centred(new BoxGeometry(...LENS).rotateY(turn).translate(bx, y + s * (BOX[1] / 2 + LENS[1] / 2), bz)),
          decor: true, drive: 'night', tag: 'lens',
        });
      }
      // outward wall-facing halo quad (v1 used a sprite)
      add({
        role: 'halo',
        geometry: dim(new PlaneGeometry(WALL_HALO, WALL_HALO).rotateY(turn).translate(x + dx * (BOX[2] + 0.08), y, z + dz * (BOX[2] + 0.08)), WALL_HALO_STRENGTH),
        decor: true, drive: 'night', tag: 'halo',
      });
      add({
        role: 'halo',
        geometry: dim(new PlaneGeometry(WALL_POOL, WALL_POOL).rotateX(-Math.PI / 2).translate(x + (dx * WALL_POOL) / 2, POOL_Y, z + (dz * WALL_POOL) / 2), WALL_POOL_STRENGTH),
        decor: true, drive: 'night', tag: 'pool',
      });
      const topY = y + BOX[1] / 2, botY = y - BOX[1] / 2;
      const roofY = wallTopAt(ctx.model, ctx.roof, x, y, z, dx, dz, topY + CONE_UP_MAX);
      const upH = Math.max(0.12, Math.min(CONE_UP_MAX, roofY - topY));
      const downH = Math.max(0.2, Math.min(CONE_L, botY - 0.14));
      const wx = x + dx * CONE_OFF, wz = z + dz * CONE_OFF;
      for (const [h, dir, ay] of [[upH, 1, topY], [downH, -1, botY]] as const) {
        add({
          role: 'beam',
          geometry: washPlane(h, dir).rotateY(turn).translate(wx, ay, wz),
          decor: true, drive: 'night', tag: 'wash',
        });
      }
      continue;
    }
    // ceiling luminaire
    add({ role: 'frame', geometry: new CylinderGeometry(DISC_R, DISC_R, DISC_H, 20).translate(x, y - DISC_H / 2, z), decor: true, tag: 'fixture' });
    add({ role: 'glow', geometry: centred(new CircleGeometry(DISC_R * 0.95, 20).rotateX(Math.PI / 2).translate(x, y - DISC_H - 0.002, z)), decor: true, drive: 'night', tag: 'lens' });
    add({ role: 'halo', geometry: dim(new PlaneGeometry(HALO, HALO).rotateX(-Math.PI / 2).translate(x, y - DISC_H - 0.05, z), HALO_STRENGTH), decor: true, drive: 'night', tag: 'halo' });
    add({ role: 'halo', geometry: dim(new PlaneGeometry(POOL, POOL).rotateX(-Math.PI / 2).translate(x, POOL_Y, z), POOL_STRENGTH), decor: true, drive: 'night', tag: 'pool' });
  }

  for (const lamp of lampHeads) {
    const [x, y, z] = lamp.pos;
    // drawn over both the procedural lamp_post shapes and Foto's glTF lamp-post slot
    add({ role: 'frame', geometry: new CylinderGeometry(lamp.r, lamp.r, lamp.h, 20).translate(x, y + lamp.h / 2, z), decor: true, tag: 'fixture' });
    add({ role: 'glow', geometry: centred(new CylinderGeometry(lamp.r + 0.004, lamp.r + 0.004, lamp.h * 0.96, 20, 1, true).translate(x, y + lamp.h / 2, z)), decor: true, drive: 'night', tag: 'lamp-head' });
    add({ role: 'halo', geometry: dim(new PlaneGeometry(HALO, HALO).rotateX(-Math.PI / 2).translate(x, y + lamp.h / 2, z), HALO_STRENGTH), decor: true, drive: 'night', tag: 'halo' });
    add({ role: 'halo', geometry: dim(new PlaneGeometry(POOL, POOL).rotateX(-Math.PI / 2).translate(x, POOL_Y, z), POOL_STRENGTH), decor: true, drive: 'night', tag: 'pool' });
  }
  return parts;
};
