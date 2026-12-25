// The roofs, as v1 house3d/scene/layers/building.js draws them: a shed roof as an extruded slab, a wing
// roof (hip, gable, flat) as its faces' slab, each with an edge band (in the frame's role, or with
// the finish's fascia a fascia in the casings' role under a lip of roof), the snow guards, and the
// roof steps between two roofs. All of it goes in the top band.
import { BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Quaternion, Shape, Vector2, Vector3 } from 'three';
import { isShed, type FaceSet, type PlaneEq, type Roof, type Vec2 } from '../../core/index.js';
import type { MaterialRole } from '../types.js';
import { flipWinding, slice } from './building-geo.js';
import { inside } from './outdoor-slabs.js';
import type { Emit, Roles, WallSpec } from './building-wall.js';
import type { BuildContext } from './context.js';

// the roof's own lip over the fascia
const FASCIA_LIP = 0.05;

export function buildRoofs(ctx: BuildContext, add: Emit, band: number, lifted: Roles, buildWall: (band: number, w: WallSpec, m: Roles) => void): void {
  const { model, roof, finish } = ctx;
  const fascia = finish.trims.fascia;
  const bandRole: MaterialRole = fascia ? 'trim' : 'frame';
  const lipOf = (thick: number): number => (fascia ? Math.min(FASCIA_LIP, thick / 2) : 0);
  const put = (geometry: BufferGeometry, role: MaterialRole): void => {
    add({ role, geometry, band, cast: true, receive: true, edges: 'solid', tag: 'roof' });
  };

  function shedRoof(points: readonly Vec2[], h: (x: number, z: number) => number, thick: number): void {
    const shape = new Shape(points.map(([x, z]) => new Vector2(x, z)));
    const gx = h(1, 0) - h(0, 0), gz = h(0, 1) - h(0, 0), alongX = Math.abs(gx) >= Math.abs(gz);
    const a = alongX ? gx : gz, s = a >= 0 ? 1 : -1, scale = Math.hypot(1, Math.abs(a));
    // with a fascia, two slabs: the fascia's below and the lip's on top, the lip all roof; the caps
    // where they meet are left out, so the fading roof shows no plane inside it
    const lip = lipOf(thick);
    const slabs: [number, number, boolean][] = [[0, thick - lip, false]];
    if (lip) slabs.push([thick - lip, lip, true]);
    slabs.forEach(([d0, depth, top]) => {
      const geo = new ExtrudeGeometry(shape, { depth, bevelEnabled: false });
      const p = geo.attributes.position!, uv = geo.attributes.uv!;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getY(i), d = p.getZ(i);
        p.setXYZ(i, x, h(x, z) - roof.gap + d0 + d, z);
        if (alongX) uv.setXY(i, s * z, s * x * scale);
        else uv.setXY(i, s * x, s * z * scale);
      }
      // the plan's (x, z) went to the extrusion's (x, y) and its depth to up, a reflection: wound as it
      // came, the top would face down and be culled, and the underside would be the roof's top
      flipWinding(geo).computeVertexNormals();
      const [caps, sides] = geo.groups as [{ start: number; count: number }, { start: number; count: number }];
      if (lip) {
        const half = caps.count / 2;
        put(slice(geo, top ? caps.start + half : caps.start, half), 'roof');
        put(slice(geo, sides.start, sides.count), top ? 'roof' : bandRole);
      } else {
        put(slice(geo, caps.start, caps.count), 'roof');
        put(slice(geo, sides.start, sides.count), bandRole);
      }
    });
  }

  // a wing roof's faces as a slab: the top and underside, and the band along the outer outline
  function wingRoof({ faces, edges: outer }: FaceSet, thick: number): void {
    const caps: number[] = [], capUv: number[] = [], band_: number[] = [], lipBand: number[] = [];
    const cut = thick - lipOf(thick);
    const at = ([a, b, c]: PlaneEq, [x, z]: Vec2, d: number): [number, number, number] => [x, a * x + b * z + c - roof.gap + d, z];
    const uvAt = ([a, b]: PlaneEq, [x, z]: Vec2): [number, number] => {
      const g = Math.hypot(a, b);
      if (g <= 1e-6) return [x, z];
      const gx = a / g, gz = b / g;
      return [x * -gz + z * gx, (x * gx + z * gz) * Math.hypot(1, g)];
    };
    type P3 = [number, number, number];
    type P2 = [number, number];
    // a triangle wound so its normal points up (up true) or down
    const tri = (p: P3, q: P3, r: P3, upP: P2, upQ: P2, upR: P2, up: boolean): void => {
      const ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
      if (ny > 0 === up) {
        caps.push(...p, ...q, ...r);
        capUv.push(...upP, ...upQ, ...upR);
      } else {
        caps.push(...p, ...r, ...q);
        capUv.push(...upP, ...upR, ...upQ);
      }
    };
    faces.forEach(({ poly, plane }) => {
      const p0 = poly[0] as Vec2, uv0 = uvAt(plane, p0);
      for (let i = 1; i + 1 < poly.length; i++) {
        const pi = poly[i] as Vec2, pj = poly[i + 1] as Vec2, uvi = uvAt(plane, pi), uvj = uvAt(plane, pj);
        tri(at(plane, p0, thick), at(plane, pi, thick), at(plane, pj, thick), uv0, uvi, uvj, true);
        tri(at(plane, p0, 0), at(plane, pi, 0), at(plane, pj, 0), uv0, uvi, uvj, false);
      }
    });
    const quad = (out: number[], p: Vec2, q: Vec2, plane: PlaneEq, d0: number, d1: number): void => {
      const a = at(plane, p, d0), b = at(plane, q, d0), c = at(plane, q, d1), d = at(plane, p, d1);
      out.push(...a, ...b, ...c, ...a, ...c, ...d);
    };
    // a quad from p to q faces (q - p) x up, (-(qz - pz), qx - px) in plan; the core's outline comes either way round (held to
    // v1's), so that side is probed just off the edge's middle and the edge turned when the roof lies there
    const outward = ([px, pz]: Vec2, [qx, qz]: Vec2): boolean => {
      const L = Math.hypot(qx - px, qz - pz) || 1, front: Vec2 = [(px + qx) / 2 - ((qz - pz) / L) * 1e-4, (pz + qz) / 2 + ((qx - px) / L) * 1e-4];
      return !faces.some(({ poly }) => inside(front, poly));
    };
    outer.forEach(([p0, q0, plane]) => {
      const [p, q] = outward(p0, q0) ? [p0, q0] : [q0, p0];
      quad(band_, p, q, plane, 0, cut);
      if (cut < thick) quad(lipBand, p, q, plane, cut, thick);
    });
    const made = (pos: number[], uv: number[]): BufferGeometry => {
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
      geo.computeVertexNormals();
      return geo;
    };
    put(made(caps, capUv), 'roof');
    put(made(band_, new Array<number>((band_.length / 3) * 2).fill(0)), bandRole);
    if (lipBand.length) put(made(lipBand, new Array<number>((lipBand.length / 3) * 2).fill(0)), 'roof');
  }

  function snowGuards(id: string, r: Roof): void {
    const guards = r.snow_guards;
    if (!Array.isArray(guards) || !guards.length) return;
    const top = roof.top(id);
    const guard = (geo: BufferGeometry): void => {
      add({ role: 'frame', geometry: geo, band, cast: true, receive: true, decor: true, tag: 'snow-guard' });
    };
    guards.forEach((sg) => {
      if (!sg || !Array.isArray(sg.a) || !Array.isArray(sg.b) || sg.a.length !== 2 || sg.b.length !== 2) return;
      const [ax, az] = sg.a, [bx, bz] = sg.b;
      if (![ax, az, bx, bz].every(Number.isFinite)) return;
      const len = Math.hypot(bx - ax, bz - az);
      if (!(len >= 0.1)) return;
      const ya = top(ax, az), yb = top(bx, bz);
      const dir = new Vector3(bx - ax, yb - ya, bz - az), fullLen = dir.length();
      const mid = new Vector3((ax + bx) / 2, (ya + yb) / 2, (az + bz) / 2);
      const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
      // two horizontal snow-guard rails above the roof surface
      [0.075, 0.155].forEach((h) => {
        guard(new CylinderGeometry(0.016, 0.016, 1, 8).applyMatrix4(new Matrix4().compose(new Vector3(mid.x, mid.y + h, mid.z), q, new Vector3(1, fullLen, 1))));
      });
      // vertical brackets spaced ~1 m along the rail, inset clamped for short rails
      const n = Math.max(2, Math.round(len / 1.0) + 1), yaw = Math.atan2(bx - ax, bz - az);
      const pad = Math.min(0.12 / len, 0.25);
      for (let i = 0; i < n; i++) {
        const t = pad + (i / (n - 1)) * (1 - 2 * pad);
        const px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = top(px, pz);
        guard(new BoxGeometry(0.032, 0.175, 0.045).rotateY(yaw).translate(px, py + 0.088, pz));
      }
    });
  }

  for (const [id, r] of Object.entries(model.roofs)) {
    const faces = roof.faces(id);
    if (faces) wingRoof(faces, r.thick);
    else if (isShed(r)) shedRoof(r.outline, roof.fns[id] as (x: number, z: number) => number, r.thick);
    snowGuards(id, r);
  }
  (model.roof_steps ?? []).forEach((s) => {
    const low = model.roofs[s.bot], fn = roof.fns[s.bot];
    if (!low || !fn) return;
    buildWall(band, { a: s.a, b: s.b, t: 0.2, top: roof.under(s.top), bot: (x, z) => fn(x, z) - roof.gap + low.thick }, lifted);
  });
}
