// The yard's everyday things (site.props): a wheelie bin, a mailbox on its post, a garden table
// with two chairs, a flower pot and a lamp post, each at [x, z] turned by rot degrees and standing
// on the deck or paving under it (v1 scene/layers/props.js, its lit branch). The lamp's glowing
// head is drawn by buildLights over both the shapes and Foto's glTF lamp-post slot.
import { BoxGeometry, BufferGeometry, CylinderGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import type { Vec2 } from '../../core/index.js';
import { merge } from '../shapes.js';
import { sink, type LayerBuilder } from './context.js';
import type { MaterialRole } from '../types.js';
import { floorAt, slabsOf } from './outdoor-slabs.js';

// the shapes in metres, x across and z along a turn of 0
const BIN = { w: 0.58, d: 0.74, h: 1.0, lid: 0.05, wheel: 0.1 };
const MAILBOX = { post: 0.07, h: 1.05, box: [0.38, 0.3, 0.2] as const };
const TABLE = { r: 0.45, h: 0.73, top: 0.04, leg: 0.05, chair: [0.44, 0.45, 0.44] as const, back: 0.42, gap: 0.62 };
const POT = { r: 0.24, h: 0.42, plant: 0.32 };
const LAMP_HEAD = 2.15; // the glowing head's underside
const LAMP = { pole: 0.045, head: [0.26, 0.14] as const, cap: 0.03, foot: [0.1, 0.12] as const };

// the box [w, h, d] a model is fitted into in place of each kind's shapes (v1 props.js FIT): the pot's a size up
// with its leaves spreading past the rim; the mailbox and the lamp post keep their own size
const FIT: Record<string, readonly [number, number, number]> = {
  bin: [BIN.w, BIN.h, BIN.d],
  garden_table: [2 * TABLE.r, TABLE.chair[1] + TABLE.back, 2 * (TABLE.gap + TABLE.chair[2] / 2)],
  pot: [3.75 * POT.r, 1.25 * (POT.h + POT.plant), 3.75 * POT.r],
};

type P3 = readonly [number, number, number];
type Draw = (put: (geo: BufferGeometry, role: MaterialRole, at: P3, scale?: P3) => void) => void;

const unit = (): BufferGeometry => new BoxGeometry(1, 1, 1), round = (): BufferGeometry => new CylinderGeometry(1, 1, 1, 24);
const wheel = (): BufferGeometry => new CylinderGeometry(1, 1, 1, 12).rotateZ(Math.PI / 2);

const SHAPES: Record<string, Draw> = {
  bin(put) {
    const { w, d, h, lid: t, wheel: r } = BIN;
    put(unit(), 'anthracite', [0, r + (h - r - t) / 2, 0], [w, h - r - t, d]);
    put(unit(), 'shell', [0, h - t / 2, 0.02], [w + 0.04, t, d + 0.06]);
    [-1, 1].forEach((s) => put(wheel(), 'shell', [(s * (w - 0.08)) / 2, r, -d / 2 + r], [0.06, r, r]));
  },
  mailbox(put) {
    const { post: p, h, box: [bw, bh, bd] } = MAILBOX;
    put(unit(), 'fence', [0, h / 2, 0], [p, h, p]);
    put(unit(), 'anthracite', [0, h + bh / 2, 0], [bw, bh, bd]);
  },
  garden_table(put) {
    const { r, h, top, leg, chair: [cw, ch, cd], back, gap } = TABLE;
    put(round(), 'timber', [0, h - top / 2, 0], [r, top, r]);
    put(round(), 'timber', [0, (h - top) / 2, 0], [leg, h - top, leg]);
    [-1, 1].forEach((s) => {
      const z = s * gap;
      put(unit(), 'timber', [0, ch, z], [cw, 0.04, cd]);
      put(unit(), 'timber', [0, ch + back / 2, z + (s * cd) / 2], [cw, back, 0.04]);
      [-1, 1].forEach((a) => [-1, 1].forEach((b) => put(unit(), 'timber', [(a * (cw - leg)) / 2, ch / 2, z + (b * (cd - leg)) / 2], [leg * 0.7, ch, leg * 0.7])));
    });
  },
  pot(put) {
    put(new CylinderGeometry(POT.r, POT.r * 0.78, POT.h, 24), 'pot', [0, POT.h / 2, 0]);
    put(round(), 'hedge', [0, POT.h + POT.plant / 2 - 0.04, 0], [POT.r * 0.85, POT.plant, POT.r * 0.85]);
  },
  lamp_post(put) {
    const { pole, head: [hr, hh], cap, foot: [fr, fh] } = LAMP;
    put(round(), 'anthracite', [0, fh / 2, 0], [fr, fh, fr]);
    put(round(), 'anthracite', [0, LAMP_HEAD / 2, 0], [pole, LAMP_HEAD, pole]);
    put(round(), 'anthracite', [0, LAMP_HEAD + hh + cap / 2, 0], [hr, cap, hr]);
  },
};

export const buildProps: LayerBuilder = (ctx) => {
  const props = ctx.model.site?.props;
  const { parts, add } = sink('props');
  if (!Array.isArray(props) || !props.length) return parts;
  const slabs = slabsOf(ctx.model.site);
  const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), sc = new Vector3();
  for (const p of props) {
    const draw = SHAPES[p.kind];
    if (!draw || !Array.isArray(p.at)) continue;
    const at = p.at as Vec2, turn = (-(p.rot ?? 0) * Math.PI) / 180, floor = floorAt(slabs, at);
    // one geometry per role, the item's parts merged as v1 merges them per material
    const byRole = new Map<MaterialRole, BufferGeometry[]>();
    draw((geo, role, [x, y, z], s = [1, 1, 1]) => {
      geo.applyMatrix4(m4.compose(v.set(x, y, z), q, sc.set(...s)));
      const list = byRole.get(role);
      if (list) list.push(geo);
      else byRole.set(role, [geo]);
    });
    // v1's model name for the kind; a theme that draws the model itself takes the slot and drops the shapes
    const kind = p.kind.replace('_', '-');
    ctx.slots.push({ kind, group: 'static', band: -1, cast: true, receive: true, at: [at[0], floor, at[1]], turn, fit: FIT[p.kind] ?? null });
    byRole.forEach((geos, role) => {
      add({ role, geometry: merge(geos).rotateY(turn).translate(at[0], floor, at[1]), cast: true, receive: true, replaces: kind, tag: p.kind });
    });
  }
  return parts;
};
