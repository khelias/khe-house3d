// Outdoor luminaires (site.lights) and lamp-post heads (site.props lamp_post, v1 scene/layers/lights.js):
// bodies in the `frame` role, every glow (lenses, outward halos as wall-facing quads, ground pools,
// up/down facade washes clipped to the roof underside, lamp-post head sleeves) in the `glow`, `halo`
// (halos and pools) and `beam` (washes) roles, on the `'night'` driver, or on `'band:<k>'` where a lifted band takes the
// light with it: a wall light is in its wall's storey, its up wash split at the wall's cuts like the wall, and a ceiling
// light goes with the roof it hangs under. Decor only (drawn by lit themes); no real-time lights.
import { BoxGeometry, BufferAttribute, CircleGeometry, CylinderGeometry, Float32BufferAttribute, PlaneGeometry } from 'three';
import { clamp, inRects, isExteriorWall, type Vec3, type Wall } from '../../core/index.js';
import { centred, type Range } from '../shapes.js';
import { bandAbove, bandOf, cutOf, sink, type BuildContext, type LayerBuilder } from './context.js';
import { floorAt, slabsOf } from './outdoor-slabs.js';

const DISC_R = 0.12, DISC_H = 0.03;
const BOX: readonly [number, number, number] = [0.10, 0.16, 0.09];
const LENS: readonly [number, number, number] = [0.08, 0.008, 0.07];
const HALO = 0.52, WALL_HALO = 0.85;
const POOL_Y = 0.14;
const POOL = 4.6, WALL_POOL = 4.2;
const CONE_L = 2.1, CONE_W = 2.8, CONE_OFF = 0.014;
/** How far from the middle of its wall a light may be written, in metres. */
const WALL_NEAR = 0.45;
const HALO_STRENGTH = 0.34, WALL_HALO_STRENGTH = 0.30, POOL_STRENGTH = 0.24, WALL_POOL_STRENGTH = 0.10, CONE_STRENGTH = 0.78;
// lamp-post head dimensions matching buildProps (props.ts)
const LAMP_HEAD_Y = 2.15, LAMP_HEAD_R = 0.26, LAMP_HEAD_H = 0.14;

function dim<T extends { attributes: { position?: unknown }; setAttribute: (name: string, attr: BufferAttribute) => unknown }>(geo: T, strength: number): T {
  const n = (geo.attributes.position as BufferAttribute).count;
  geo.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(strength), 3));
  return geo;
}

/**
 * A wall wash quad from y0 to y1 off the fixture's exit, as far across as the wall goes and at most CONE_W; its uv is
 * the whole cone's, v 0 at the exit, so a wash that ends short is the cone cut off, not squeezed.
 */
function washPlane([y0, y1]: Range, across: Range): PlaneGeometry {
  const left = Math.max(-CONE_W / 2, across[0]), right = Math.min(CONE_W / 2, across[1]);
  const geo = new PlaneGeometry(right - left, y1 - y0).translate((left + right) / 2, (y0 + y1) / 2, 0);
  const pos = geo.attributes.position!, uv = geo.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + pos.getX(i) / CONE_W, Math.abs(pos.getY(i)) / CONE_L);
  return dim(geo, CONE_STRENGTH);
}

/**
 * The wall a light hangs on: its storey, its highest `top` over the light, the `cut` of its storey and how far it runs
 * `across` to the light's sides, along (dz, -dx); no limit without a wall.
 */
function wallAt(ctx: BuildContext, [x, y, z]: Vec3, dx: number, dz: number): { storey: number; top: number; cut: number; across: Range } {
  const { roof, storeys } = ctx, floorOf = (w: Wall): number => storeys.list[ctx.levelOf(w)]?.floor ?? 0;
  const px = x - dx * 0.2, pz = z - dz * 0.2;
  const along = (ax: number, az: number): number => (ax - x) * dz - (az - z) * dx;
  let top = -Infinity, hung: Wall | null = null;
  const runs: Range[] = [];
  for (const w of ctx.model.walls ?? []) {
    if (!isExteriorWall(w) || (typeof w.top === 'string' && !(w.top in roof.fns))) continue;
    const over = roof.topFn(w.top)(x, z), vx = w.b[0] - w.a[0], vz = w.b[1] - w.a[1], len = Math.hypot(vx, vz);
    if (!(Number.isFinite(over) && over > y) || len < 1e-6) continue;
    // the wall's point nearest to the light: how far out of the light's wall and how far along it
    const t = clamp(((px - w.a[0]) * vx + (pz - w.a[1]) * vz) / (len * len), 0, 1), qx = w.a[0] + vx * t, qz = w.a[1] + vz * t;
    const out = (qx - px) * dx + (qz - pz) * dz, s = along(w.a[0], w.a[1]), e = along(w.b[0], w.b[1]);
    if (Math.abs(out) > WALL_NEAR) continue;
    const facing = Math.abs((vx * dx + vz * dz) / len), isInLine = facing <= 0.3;
    const isBehind = isInLine && Math.hypot(qx - px, qz - pz) <= WALL_NEAR;
    if (isBehind) top = Math.max(top, over);
    if (floorOf(w) > y) continue;
    if (isBehind && (!hung || floorOf(w) > floorOf(hung))) hung = w;
    if (isInLine) runs.push([Math.min(s, e), Math.max(s, e)]);
    // a model ends a wall at the corner or at the middle of the wall it meets there, so the other wall's thickness counts too
    else if (facing > 0.95) runs.push([along(qx, qz) - w.t / 2, along(qx, qz) + w.t / 2]);
  }
  const storey = hung ? ctx.levelOf(hung) : ctx.storeyOf({ pos: [x, y, z] });
  const cut = (hung && cutOf(ctx, hung)) || (storeys.list[storey]?.cut ?? ctx.ceiling);
  // the runs that touch, joined, up to the one the light is on
  let across: Range = [-Infinity, -Infinity];
  for (const [s0, s1] of runs.sort((m, n) => m[0] - n[0])) {
    if (s0 <= across[1] + 0.05) across = [across[0], Math.max(across[1], s1)];
    else if (across[1] < 0) across = [s0, s1];
  }
  const isOnWall = across[0] <= 0 && across[1] > 0;
  return { storey, top: top > -Infinity ? top : Infinity, cut, across: isOnWall ? across : [-Infinity, Infinity] };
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
      const topY = y + BOX[1] / 2, botY = y - BOX[1] / 2;
      const wall = wallAt(ctx, l.pos, dx, dz);
      const band = bandOf(ctx, wall.storey);
      const bx = x + (dx * BOX[2]) / 2, bz = z + (dz * BOX[2]) / 2;
      add({ role: 'frame', geometry: new BoxGeometry(...BOX).rotateY(turn).translate(bx, y, bz), band, decor: true, tag: 'fixture' });
      for (const s of [-1, 1] as const) {
        add({
          role: 'glow',
          geometry: centred(new BoxGeometry(...LENS).rotateY(turn).translate(bx, y + s * (BOX[1] / 2 + LENS[1] / 2), bz)),
          band, decor: true, drive: 'night', tag: 'lens',
        });
      }
      // outward wall-facing halo quad (v1 used a sprite)
      add({
        role: 'halo',
        geometry: dim(new PlaneGeometry(WALL_HALO, WALL_HALO).rotateY(turn).translate(x + dx * (BOX[2] + 0.08), y, z + dz * (BOX[2] + 0.08)), WALL_HALO_STRENGTH),
        band, decor: true, drive: 'night', tag: 'halo',
      });
      add({
        role: 'halo',
        geometry: dim(new PlaneGeometry(WALL_POOL, WALL_POOL).rotateX(-Math.PI / 2).translate(x + (dx * WALL_POOL) / 2, POOL_Y, z + (dz * WALL_POOL) / 2), WALL_POOL_STRENGTH),
        band, decor: true, drive: 'night', tag: 'pool',
      });
      const upH = Math.max(0.12, Math.min(CONE_L, wall.top - topY));
      const downH = Math.max(0.2, Math.min(CONE_L, botY - 0.14));
      const wash = (ys: Range, exitY: number, drive: string): void => {
        if (ys[1] - ys[0] < 1e-3) return;
        add({
          role: 'beam',
          geometry: washPlane(ys, wall.across).rotateY(turn).translate(x + dx * CONE_OFF, exitY, z + dz * CONE_OFF),
          band, decor: true, drive, tag: 'wash',
        });
      };
      wash([-downH, 0], botY, 'night');
      // the up wash over its storey's cut goes out with the band the wall there lifts in: by its drive, since a batch in that band would cost a material more
      for (let s = wall.storey, from = 0; from < upH; s++) {
        const cut = s === wall.storey ? wall.cut : ctx.storeys.list[s]?.cut ?? Infinity;
        const to = clamp(cut - topY, from, upH);
        wash([from, to], topY, s === wall.storey ? 'night' : `band:${bandAbove(ctx, s - 1)}`);
        from = to;
      }
      continue;
    }
    // a ceiling luminaire goes with what it hangs under, a storey over it or else a roof: its body in that band (casting like the roof,
    // so in its batch), its glow by the band's drive; the light on the ground stays, or the porch would go dark. The pergola never lifts
    const isUnderPergola = !!site.pergola && y <= (site.pergola.height ?? 0) + 0.01 && inRects([site.pergola.rect], [x, z]);
    const storey = ctx.storeyOf({ pos: l.pos }), isUnderStorey = (ctx.model.rooms ?? []).some((r) => ctx.levelOf(r) > storey && inRects(r.rects, [x, z]));
    const band = isUnderPergola ? -1 : isUnderStorey ? bandAbove(ctx, storey) : ctx.storeys.list.length - 1, drive = isUnderPergola ? 'night' : `band:${band}`;
    add({ role: 'frame', geometry: new CylinderGeometry(DISC_R, DISC_R, DISC_H, 20).translate(x, y - DISC_H / 2, z), band, cast: true, receive: true, decor: true, tag: 'fixture' });
    add({ role: 'glow', geometry: centred(new CircleGeometry(DISC_R * 0.95, 20).rotateX(Math.PI / 2).translate(x, y - DISC_H - 0.002, z)), decor: true, drive, tag: 'lens' });
    add({ role: 'halo', geometry: dim(new PlaneGeometry(HALO, HALO).rotateX(-Math.PI / 2).translate(x, y - DISC_H - 0.05, z), HALO_STRENGTH), decor: true, drive, tag: 'halo' });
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
