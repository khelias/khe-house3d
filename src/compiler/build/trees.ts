// The trees layer (v1 house3d/scene/layers/trees.js): each tree's crown as a clump of soft lobes,
// its trunk and, for an apple or a maple, its forked branches. With a foliage tier (a theme that
// draws cards, v1's Foto) the crown is a dark body at CROWN_SHRINK under leaf cards in summer, and
// forked branches (every season, in place of the struts) carry twig cards in winter. The winter
// caps are not drawn here.
import { CylinderGeometry, IcosahedronGeometry, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { merge, seeded, shade, strut } from '../shapes.js';
import type { Part } from '../types.js';
import { sink, type BuildContext } from './context.js';
import { bakeChain, matrixOf } from './garden-geo.js';
import { CAP_OUT } from './winter-snow.js';
import { bareCrown, CROWN_SHRINK, crownCards, type CrownSpec, type Lobe } from './foliage.js';

const TRUNK: Record<string, number> = { apple: 0.3, birch: 0.4, maple: 0.3 };
type Ring = readonly [count: number, height: number, out: number, radius: number];
interface Habit { rings: readonly Ring[]; jitter: number; branches: number }
const MAPLE: Habit = { rings: [[1, 0.4, 0, 0.6], [5, 0.15, 0.42, 0.52], [4, -0.3, 0.35, 0.54]], jitter: 0.08, branches: 3 };
const KINDS: Record<string, Habit> = {
  maple: MAPLE,
  apple: { rings: [[1, 0.36, 0, 0.62], [6, 0.1, 0.46, 0.5], [3, -0.38, 0.3, 0.5]], jitter: 0.1, branches: 3 },
  birch: { rings: [[1, 0.55, 0, 0.44], [4, 0.3, 0.5, 0.4], [4, -0.12, 0.52, 0.42], [3, -0.55, 0.38, 0.38]], jitter: 0.16, branches: 0 },
};
// winter's cap on each lobe that reaches into the crown's upper third (v1 winter.js lobeCaps), a cap LOBE_CAP from its top
const LOBE_CAP = 0.95;
const LOBE_DETAIL = 2, SHADE_LOW = 0.72, SHADE_INNER = 0.9, TRUNK_SIDES = 8, BODY_LIGHT = 0.6;


/** A kind's lobes in the crown's unit sphere, drawn from rand (the tree's seeded sequence). */
function lobesOf({ rings, jitter }: Habit, rand: () => number): Lobe[] {
  const turn = rand() * 2 * Math.PI, lobes: Lobe[] = [], v = (): number => 1 + jitter * (2 * rand() - 1);
  rings.forEach(([n, y, d, r], k) => {
    for (let i = 0; i < n; i++) {
      const a = turn + k + (i * 2 * Math.PI) / n + jitter * (rand() - 0.5);
      const c = new Vector3(d * v() * Math.cos(a), y + jitter * (rand() - 0.5) * 0.5, d * v() * Math.sin(a));
      // shrunk where it would reach past the unit sphere
      lobes.push([c, Math.min(r * v(), 1 - c.length())]);
    }
  });
  return lobes;
}

/** The lobes as one geometry with the shades in a colour attribute. */
function clump(lobes: readonly Lobe[], rand: () => number): BufferGeometry {
  const v = new Vector3(), n = new Vector3();
  return merge(
    lobes.map(([c, r]) => {
      const g = new IcosahedronGeometry(r, LOBE_DETAIL), p = g.attributes.position!, nrm = g.attributes.normal!;
      const tint = 0.94 + 0.06 * rand();
      g.translate(c.x, c.y, c.z);
      // each normal leans from its lobe's towards the clump's, so the lobes show in the outline more than in the shading
      for (let k = 0; k < p.count; k++) {
        v.fromBufferAttribute(p, k);
        n.copy(v).sub(c).divideScalar(r).multiplyScalar(1 - BODY_LIGHT).addScaledVector(v.normalize(), BODY_LIGHT).normalize();
        nrm.setXYZ(k, n.x, n.y, n.z);
      }
      g.deleteAttribute('uv');
      // darker underneath, and darker where a vertex lies deep inside the clump
      return shade(g, (px, py, pz) => {
        const under = SHADE_LOW + (1 - SHADE_LOW) * Math.min(1, Math.max(0, (py + 1) / 1.6));
        const inner = SHADE_INNER + (1 - SHADE_INNER) * Math.min(1, Math.hypot(px, py, pz) / 0.9);
        return tint * under * inner;
      });
    }),
  );
}

export function buildTrees(ctx: BuildContext): Part[] {
  const trees = ctx.model.site?.trees ?? [], tier = ctx.foliage;
  const { parts, add } = sink('trees');
  if (!trees.length) return parts;
  const drawn = trees.map(({ id, kind }) => {
    const rand = seeded(id);
    return { rand, lobes: lobesOf(KINDS[kind] ?? MAPLE, rand) };
  });
  trees.forEach(({ id, kind, pos: [x, z], height, crown }, i) => {
    const top = height * (TRUNK[kind] ?? 0.3), w = Math.min(Math.max(height * 0.025, 0.1), 0.35);
    const habit = KINDS[kind] ?? MAPLE, { rand, lobes } = drawn[i]!, centreY = (top + height) / 2, ry = (height - top) / 2;
    const spec: CrownSpec = { kind, lobes, centre: [x, centreY, z], radii: [crown / 2, ry] };
    // the crown's body, under its cards a shrunk dark core that only summer shows
    const shrink = tier ? CROWN_SHRINK : 1;
    add({
      role: tier ? 'crownUnder' : 'crown',
      geometry: bakeChain(clump(lobes, rand), matrixOf([x, centreY, z], [0, 0, 0], [(crown / 2) * shrink, ry * shrink, (crown / 2) * shrink])),
      group: 'trees', cast: true, tag: 'crown', ...(tier && { season: 'summer' as const }),
    });
    if (tier) add({ role: 'leafCard', geometry: crownCards(tier, spec, crown, seeded(`cards ${id}`)), group: 'trees', cast: true, season: 'summer', tag: 'cards' });
    // the trunk runs a third of the way up into the crown, a birch's to its middle
    const birch = kind === 'birch', end = birch ? centreY : top + ry / 3;
    add({
      role: birch ? 'bark' : 'trunk', geometry: new CylinderGeometry(w * 0.3, w * 0.55, end, TRUNK_SIDES).translate(x, end / 2, z),
      group: 'trees', cast: true, edges: 'solid', tag: 'trunk',
    });
    // a crown that keeps its leaves in winter (no foliage tier) wears snow on its upper lobes
    if (!tier) {
      const out = CAP_OUT / Math.min(crown / 2, ry), caps = lobes.filter(([c, r]) => c.y + r > 1 / 3).map(([c, r]) => new SphereGeometry(r + out, 12, 5, 0, 2 * Math.PI, 0, LOBE_CAP).translate(c.x, c.y, c.z));
      if (caps.length) add({ role: 'snow', geometry: bakeChain(merge(caps), matrixOf([x, centreY, z], [0, 0, 0], [crown / 2, ry, crown / 2])), group: 'trees', receive: true, season: 'winter', decor: true, tag: 'cap' });
    }
    const turn = rand() * 2 * Math.PI;
    if (tier) {
      // forked branches in place of the struts, every season; in winter twig cards on them
      const bare = bareCrown(tier, { ...spec, top, end, width: w }, seeded(`bare ${id}`));
      if (bare.branches) add({ role: 'trunk', geometry: bare.branches, group: 'trees', cast: true, tag: 'branch' });
      if (bare.leader) add({ role: 'bark', geometry: bare.leader, group: 'trees', cast: true, tag: 'branch' });
      add({ role: birch ? 'birchCard' : 'bareCard', geometry: bare.twigs, group: 'trees', cast: true, season: 'winter', tag: 'twigs' });
      return;
    }
    for (let b = 0; b < habit.branches; b++) {
      const a = turn + (b * 2 * Math.PI) / habit.branches, r = (crown / 2) * 0.45;
      add({
        role: 'trunk', geometry: strut([x, top, z], [x + r * Math.cos(a), top + ry * 0.75, z + r * Math.sin(a)], w * 0.35, w * 0.35),
        group: 'trees', cast: true, decor: true, tag: 'branch',
      });
    }
  });
  return parts;
}
