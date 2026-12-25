// The night lights' anchors, from the model alone: the tub's blue light, the festoon's warm point
// lights and the pergola modules' spots (v1 house3d/scene/layers/future.js, pergola.js). Same
// numbers as v1; the runtime decides how many become real lights.
import { Matrix4, QuadraticBezierCurve3, Vector3 } from 'three';
import { TUB_HEIGHTS, type HouseModel } from '../core/index.js';
import { FEST } from './build/future.js';
import type { LightAnchor } from './types.js';

const BLUE = { color: '#3f9dff', power: 6, reach: 5, over: 0.06 };
const FEST_LIGHT = { color: '#ffc27a', power: 7, reach: 7, every: 5, most: 4, under: 0.3 };
const SPOT = { color: '#ffc27a', power: 10, reach: 8, angle: 1.38, penumbra: 1.0, under: 0.25 };

export function lightAnchors(model: Pick<HouseModel, 'future' | 'site'>): LightAnchor[] {
  const out: LightAnchor[] = [];
  const items = (model.future?.items ?? []).filter((it) => it && Array.isArray(it.pos));
  for (const it of items) {
    // v1 lights the octagon tub only
    if (it.kind !== 'tub' || it.shape !== 'octagon') continue;
    const rimY = it.heights?.rim ?? TUB_HEIGHTS.rim;
    out.push({ id: it.id, kind: 'tub', light: 'point', group: 'future', position: [it.pos[0], rimY + BLUE.over, it.pos[1]], color: BLUE.color, intensity: BLUE.power, distance: BLUE.reach });
  }
  for (const it of items) {
    const path = it.path ?? [];
    if (it.kind !== 'festoon' || path.length < 2) continue;
    // the path is in the item's frame: turned by rot (the way future.ts turns the item), then stood at pos
    const turn = new Matrix4().makeRotationY(-((it.rot ?? 0) * Math.PI) / 180);
    const P = path.map(([x, y, z]) => { const p = new Vector3(x, y, z).applyMatrix4(turn); return p.set(p.x + it.pos[0], p.y, p.z + it.pos[1]); });
    const curves = P.slice(1).map((b, i) => {
      const a = P[i]!, span = a.distanceTo(b), sag = FEST.sag * span + FEST.sag0, c = a.clone().add(b).multiplyScalar(0.5);
      c.y -= 2 * sag;
      return new QuadraticBezierCurve3(a, c, b);
    });
    const lens = curves.map((c) => c.getLength()), total = lens.reduce((s, v) => s + v, 0), n = Math.min(FEST_LIGHT.most, Math.ceil(total / FEST_LIGHT.every));
    for (let j = 0; j < n; j++) {
      let t = ((j + 0.5) / n) * total, k = 0;
      while (k < curves.length - 1 && t > lens[k]!) t -= lens[k++]!;
      const p = curves[k]!.getPointAt(Math.min(1, t / lens[k]!));
      out.push({ id: it.id, kind: 'festoon', light: 'point', group: 'future', position: [p.x, p.y - FEST_LIGHT.under, p.z], color: FEST_LIGHT.color, intensity: FEST_LIGHT.power, distance: FEST_LIGHT.reach });
    }
  }
  const pg = model.site?.pergola;
  if (pg) {
    const [x0, z0, x1, z1] = pg.rect, Hp = pg.height ?? 0, n = pg.modules || 1, W = (x1 - x0) / n;
    for (let u = 0; u < n; u++) {
      const sx = x0 + (u + 0.5) * W, sz = (z0 + z1) / 2;
      out.push({
        id: 'pergola', kind: 'pergola', light: 'spot', group: 'static', position: [sx, Hp - SPOT.under, sz], target: [sx, 0, sz],
        color: SPOT.color, intensity: SPOT.power, distance: SPOT.reach, angle: SPOT.angle, penumbra: SPOT.penumbra,
      });
    }
  }
  return out;
}
