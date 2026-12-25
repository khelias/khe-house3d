// The model's own finish data, resolved once: what v1 kit.js resolveLook() reads of `model.look` that
// changes geometry (the cladding's boards, the trims, the base strip). A theme dresses the roles;
// the builders only ever see this typed Finish. The one file in src/compiler that reads the model's finish.
import type { HouseModel } from '../core/index.js';

export interface Finish {
  cladding: { pattern: 'plain' } | { pattern: 'boards'; angle_deg: 0 | 45 | 90; board?: number; groove?: number };
  roof: { pattern: 'plain' | 'seam' | 'tile' };
  trims: { openings: boolean; corners: boolean; base: boolean; fascia: boolean };
  /** The base strip's height in metres; it is drawn in role `base`, which a theme dresses as `frame` unless the model names a `base` surface. */
  base: { height: number };
  /** The surfaces the model names in `look.surfaces`, by v1 surface name: colour and the finishes it gives. */
  surfaces: Readonly<Record<string, { color: string; roughness?: number; metalness?: number }>>;
}

const BASE_H = 0.12, BASE_RANGE = [0.05, 1] as const, BOARD_RANGE = [0.08, 0.4] as const, GROOVE_RANGE = [0.02, 0.25] as const;
const within = (v: unknown, [lo, hi]: readonly [number, number]): v is number => typeof v === 'number' && v >= lo && v <= hi;

/** v1 kit.js resolveLook()'s geometry part; a surface counts as named when the model gives it a colour. */
export function finishOf(model: HouseModel): Finish {
  const own = model.look;
  const surfaces: Record<string, { color: string; roughness?: number; metalness?: number }> = {};
  for (const [k, v] of Object.entries(own?.surfaces ?? {})) {
    const o = typeof v === 'string' ? { color: v } : v;
    if (!o || typeof o !== 'object' || typeof o.color !== 'string') continue;
    surfaces[k] = { color: o.color, ...(typeof o.roughness === 'number' && { roughness: o.roughness }), ...(typeof o.metalness === 'number' && { metalness: o.metalness }) };
  }
  const c = own?.cladding && typeof own.cladding === 'object' ? own.cladding : { pattern: 'plain' as const };
  const cladding: Finish['cladding'] =
    c.pattern === 'boards'
      ? {
          pattern: 'boards',
          angle_deg: c.angle_deg === 0 || c.angle_deg === 90 ? c.angle_deg : 45,
          ...(within(c.board, BOARD_RANGE) && { board: c.board }),
          ...(within(c.groove, GROOVE_RANGE) && { groove: c.groove }),
        }
      : { pattern: 'plain' };
  const r = own?.roof && typeof own.roof === 'object' ? own.roof : { pattern: 'plain' as const };
  const roof: Finish['roof'] = r.pattern === 'seam' || r.pattern === 'tile' ? { pattern: r.pattern } : { pattern: 'plain' };
  const t = own?.trims ?? {};
  const h = typeof t.base === 'object' && t.base !== null ? t.base.height : undefined;
  const high = within(h, BASE_RANGE);
  const trims = {
    openings: t.openings === true,
    corners: t.corners === true,
    fascia: t.fascia === true,
    base: t.base === true || high,
  };
  return {
    cladding,
    roof,
    trims,
    base: { height: high ? h : BASE_H },
    surfaces,
  };
}
