// What v1 draws, counted per fixture, per style and per layer, through the engine tests' harness:
// visible mesh and line objects (an InstancedMesh once), triangles, unique materials, world-space
// surface area and bounding box, and the objects of parts v2's compiler defers (see DEFERRED).
// `node scripts/house3d-v1-stats.mjs` prints a summary; `--json` prints the data the compiler's
// parity tests read (src/compiler/__tests__/v1-stats.json).
import { THREE, buildAll, loadModel, options, rootsOf } from '../tests/house3d/engine-harness.mjs';

export const FIXTURES = ['fixture-model.md', 'fixture-twostorey.md', 'fixture-storeys.md', 'fixture-demo.md'];
export const STYLES = ['simple', 'real'];

// parts the compiler does not draw (or draws in the `glow` role, which expectLayerParity excludes
// from body parity): grass tufts, leaf, hedge and twig cards, glTF replacements ('model'), halos (sprites in v1,
// the lights' quads in v2), lenses/washes/pools/caps/bulbs/doorglow (v2's `glow` role), pendant weave lines, and
// winter's flakes (runtime geometry, with the snowfall option). `doorglow` is all-glow (and starts hidden in v1).
// Winter's snow, the Christmas trees and the PV snow are counted. Every Points object, whatever its part, is deferred
// from the triangle counts and tallied in `points` (point counts per part).
export const DEFERRED_PARTS = new Set(['tufts', 'cards', 'twigs', 'model', 'halo', 'doorglow', 'bulbs', 'flakes', 'pool', 'cap', 'lens', 'wash', 'glow', 'weave']);
export const DEFERRED_LAYERS = new Set(['doorglow']);
// a deferred part a layer counts all the same: the section caps in the interior, the snow caps on the hedges, the thuja and
// the crowns (winter's layer and the trees'), the wash on the walls in winter's layer; the fixtures', lights', future and
// doorglow layers' parts of those names stay deferred
export const COUNTED_IN = { cap: ['interior', 'winter', 'trees'], wash: ['winter'] };

const r = (v, d = 4) => Number(v.toFixed(d));

function meshStats(o) {
  const g = o.geometry;
  if (!g || !g.attributes || !g.attributes.position) return null;
  const pos = g.attributes.position;
  const index = g.index;
  const triCount = o.isMesh ? (index ? index.count : pos.count) / 3 : 0;
  const instances = o.isInstancedMesh ? o.count : 1;
  const mats = o.isInstancedMesh ? Array.from({ length: instances }, (_, i) => {
    const m = new THREE.Matrix4();
    o.getMatrixAt(i, m);
    return m.premultiply(o.matrixWorld);
  }) : [o.matrixWorld];
  let area = 0;
  const box = new THREE.Box3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  for (const m of mats) {
    for (let k = 0; k < pos.count; k++) box.expandByPoint(a.fromBufferAttribute(pos, k).applyMatrix4(m));
    if (!o.isMesh) continue;
    const n = triCount;
    for (let t = 0; t < n; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3, i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1, i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(m);
      b.fromBufferAttribute(pos, i1).applyMatrix4(m);
      c.fromBufferAttribute(pos, i2).applyMatrix4(m);
      area += ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
    }
  }
  return { triangles: triCount * instances, area, box };
}

export function layerStats(L, id) {
  const objects = { mesh: 0, instanced: 0, line: 0, deferred: 0 };
  const points = {};
  const mats = new Set();
  const box = new THREE.Box3();
  let triangles = 0, area = 0, deferredTriangles = 0;
  const deferredLayer = DEFERRED_LAYERS.has(id);
  rootsOf(L).forEach(root => root.updateMatrixWorld(true));
  rootsOf(L).forEach(root => root.traverse(o => {
    if (!o.isMesh && !o.isLine && !o.isPoints) return;
    if (o.visible === false) return;
    const s = meshStats(o);
    if (o.isPoints) points[o.userData.part || '-'] = (points[o.userData.part || '-'] || 0) + o.geometry.attributes.position.count;
    const deferred = deferredLayer || (DEFERRED_PARTS.has(o.userData.part) && !(COUNTED_IN[o.userData.part] || []).includes(id)) || o.isPoints;
    if (o.isLine) objects.line++;
    else if (o.isInstancedMesh) objects.instanced++;
    else if (o.isMesh) objects.mesh++;
    if (deferred) { objects.deferred++; if (s) deferredTriangles += s.triangles; return; }
    const list = Array.isArray(o.material) ? o.material : [o.material];
    list.forEach(m => mats.add(m));
    if (!s) return;
    triangles += s.triangles;
    area += s.area;
    // lines (the lot outline, ropes) are not parts: they count as objects only
    if (o.isMesh && !s.box.isEmpty()) box.union(s.box);
  }));
  return {
    objects: objects.mesh + objects.instanced + objects.line,
    lines: objects.line,
    deferredObjects: objects.deferred,
    ...(Object.keys(points).length && { points }),
    deferredTriangles,
    triangles,
    materials: mats.size,
    area: r(area, 6),
    bbox: box.isEmpty() ? null : [box.min, box.max].map(p => [r(p.x, 6), r(p.y, 6), r(p.z, 6)])
  };
}

// What v1's Foto (style 'photo') draws as foliage, per tier: the instanced leaf cards on the crowns, the hedges' cards
// and the winter twig cards (counts, triangles, area, box), and the bare crowns' branch meshes, which every season
// draws. Hidden meshes count (v1 shows them by season); the compiler's foliage parity reads these.
export const TIERS = ['high', 'low'];

function partStats(roots, part) {
  const out = { count: 0, triangles: 0, area: 0 }, box = new THREE.Box3();
  roots.forEach(root => root.updateMatrixWorld(true));
  roots.forEach(root => root.traverse(o => {
    if (!o.isMesh || o.userData.part !== part) return;
    const s = meshStats(o);
    out.count += o.isInstancedMesh ? o.count : 1;
    out.triangles += s.triangles;
    out.area += s.area;
    box.union(s.box);
  }));
  return { ...out, area: r(out.area, 6), bbox: box.isEmpty() ? null : [box.min, box.max].map(p => [r(p.x, 6), r(p.y, 6), r(p.z, 6)]) };
}

export function foliage(opts, m) {
  const out = {};
  for (const quality of TIERS) {
    const { byId } = buildAll({ ...opts, style: 'photo', quality }, m);
    const trees = byId.trees ? rootsOf(byId.trees) : [], site = byId.site ? rootsOf(byId.site) : [];
    out[quality] = {
      crownCards: partStats(trees, 'cards'),
      hedgeCards: partStats(site, 'cards'),
      twigCards: partStats(trees, 'twigs'),
      branches: partStats(trees, 'branch')
    };
  }
  return out;
}

// winter's snow and lights by part, per layer that holds them, and the winter layer's own record (its icicle paths, the
// plant strings and the trees' LED and bauble counts)
const WINTER_PARTS = { winter: ['roof-snow', 'garage-snow', 'dust', 'cap', 'wash'], trees: ['cap'], future: ['pv-snow'] };

function winterBlock(byId) {
  const parts = {};
  for (const [layer, names] of Object.entries(WINTER_PARTS)) {
    if (!byId[layer]) continue;
    parts[layer] = Object.fromEntries(names.map(n => [n, partStats(rootsOf(byId[layer]), n)]));
  }
  return { ...byId.winter.group.userData.winter, parts };
}

export function collect() {
  const out = {};
  for (const fx of FIXTURES) {
    const m = loadModel(fx);
    const opts = {
      ...options,
      car: m.car && m.car.profile && m.car.path ? { profile: m.car.profile, path: m.car.path } : undefined,
      surroundings: m.surroundings
    };
    out[fx] = {};
    for (const style of STYLES) {
      const { built, byId } = buildAll({ ...opts, style }, m);
      // the car parked at its path's end (the drive gate shut), the fans of the devices that look somewhere
      if (byId.car) byId.car.api.setCar('parked');
      if (byId.fans) byId.fans.markers((m.devices || []).filter(d => d.look).map(d => ({ pos: d.pos, look: d.look })));
      const layers = {};
      const total = { objects: 0, lines: 0, triangles: 0 };
      for (const { want, L } of built) {
        const s = layerStats(L, want);
        layers[want] = s;
        total.objects += s.objects;
        total.lines += s.lines;
        total.triangles += s.triangles;
      }
      out[fx][style] = { total, layers };
      if (style === 'real') {
        if (byId.winter) out[fx][style].winter = winterBlock(byId);
        // the drive gate open (setGate 1), its leaves where they stand then: the gates layer as it is then
        const gate = opts.car && byId.gates && byId.gates.api.driveGate(opts.car.path);
        if (gate) {
          byId.gates.api.setGate(gate, 1);
          out[fx][style].gateOpen = layerStats(byId.gates, 'gates');
          byId.gates.api.setGate(gate, 0);
        }
      }
    }
    out[fx].foliage = foliage(opts, m);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = collect();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(data, null, 1));
  } else {
    for (const [fx, styles] of Object.entries(data)) {
      for (const [style, { total, layers }] of Object.entries(styles)) {
        console.log(`${fx} ${style}: ${total.objects} objects (${total.lines} lines), ${total.triangles} triangles`);
        for (const [id, s] of Object.entries(layers)) {
          console.log(`  ${id.padEnd(13)} ${String(s.objects).padStart(4)} objects ${String(s.lines).padStart(4)} lines ${String(s.triangles).padStart(7)} tris ${String(s.materials).padStart(3)} materials  deferred ${s.deferredObjects}`);
        }
      }
    }
  }
}
