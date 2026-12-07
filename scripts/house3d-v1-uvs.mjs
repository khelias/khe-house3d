// What v1's patterned surfaces' UVs look like, per fixture and role: for every visible mesh whose
// material carries one of the kit's pattern textures, or is a cladding or roof one (cladding boards, roof profile, deck, paving,
// floor planks, tiles, kitchen splash tiles, fence mesh, lawn, asphalt, tub staves, water normal
// map), the summed world-space triangle area, the summed |UV| triangle area (raw uv, the texture
// repeat not applied) and their ratio: the texture density the compiler's builders must reproduce
// (src/compiler/__tests__/uv-density.test.ts). Same traversal and deferred parts as house3d-v1-stats.mjs.
// `node scripts/house3d-v1-uvs.mjs` prints a summary; regenerate the test's data with
// `node scripts/house3d-v1-uvs.mjs --json > src/compiler/__tests__/v1-uvs.json`.
import { THREE, buildAll, loadModel, options, rootsOf } from '../tests/house3d/engine-harness.mjs';
import { DEFERRED_LAYERS, DEFERRED_PARTS, FIXTURES } from './house3d-v1-stats.mjs';

// role -> the kit's cached texture(s), read after the build (they cache; a texture the build never made is made now and matches nothing)
const TEXTURES = kit => ({
  cladding: kit.boards(),
  roof: [kit.roofMap()],
  deck: [kit.deckBoards()],
  paving: [kit.pavers()],
  floor: [kit.planks()],
  tile: [kit.tiles()],
  splash: [kit.splashTiles()],
  mesh: [kit.wireMesh()],
  lawn: [kit.lawn()],
  road: [kit.asphalt()],
  tubWood: [kit.tubStaves()]
});

const sig = v => Number(v.toPrecision(6));

// the cladding and the roof are patterned or plain by the look, and the compiler emits one UV set either
// way, so a plain one counts too (by the role look.material() gave it): a fixture whose look is
// plain still has the density a pattern would be drawn at
const BY_ROLE = new Set(['cladding', 'roof']);

function roleOf(material, textures, water) {
  if (material.normalMap && material.normalMap === water) return 'water';
  if (material.map) for (const [role, list] of Object.entries(textures)) if (list.includes(material.map)) return role;
  const role = material.userData && material.userData.role;
  return BY_ROLE.has(role) ? role : null;
}

// the triangles [from, to) of o's geometry
function areas(o, from, to) {
  const g = o.geometry, pos = g.attributes.position, uv = g.attributes.uv, index = g.index;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3();
  let world = 0, uvArea = 0;
  for (let t = from; t < to; t++) {
    const i = [0, 1, 2].map(j => (index ? index.getX(t * 3 + j) : t * 3 + j));
    a.fromBufferAttribute(pos, i[0]).applyMatrix4(o.matrixWorld);
    b.fromBufferAttribute(pos, i[1]).applyMatrix4(o.matrixWorld);
    c.fromBufferAttribute(pos, i[2]).applyMatrix4(o.matrixWorld);
    world += ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
    const [u0, v0, u1, v1, u2, v2] = i.flatMap(k => [uv.getX(k), uv.getY(k)]);
    uvArea += Math.abs((u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0)) / 2;
  }
  return { world, uv: uvArea };
}

export function collect() {
  const out = {};
  for (const fx of FIXTURES) {
    const m = loadModel(fx);
    const opts = {
      ...options,
      car: m.car && m.car.profile && m.car.path ? { profile: m.car.profile, path: m.car.path } : undefined,
      surroundings: m.surroundings,
      style: 'real'
    };
    const { ctx, built } = buildAll(opts, m);
    const textures = TEXTURES(ctx.kit), water = ctx.kit.waterNormal();
    const sums = {};
    for (const { want, L } of built) {
      if (DEFERRED_LAYERS.has(want)) continue;
      rootsOf(L).forEach(root => root.updateMatrixWorld(true));
      rootsOf(L).forEach(root => root.traverse(o => {
        if (!o.isMesh || o.isInstancedMesh || o.visible === false || DEFERRED_PARTS.has(o.userData.part)) return;
        if (!o.geometry || !o.geometry.attributes.uv) return;
        // a material array draws its geometry groups: each group's triangles with its own material
        const g = o.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
        const ranges = Array.isArray(o.material)
          ? g.groups.map(({ start, count, materialIndex }) => ({ material: o.material[materialIndex], from: start / 3, to: (start + count) / 3 }))
          : [{ material: o.material, from: 0, to: tris }];
        for (const { material, from, to } of ranges) {
          const role = material && roleOf(material, textures, water);
          if (!role) continue;
          const s = areas(o, from, to);
          const t = (sums[role] ||= { world: 0, uv: 0 });
          t.world += s.world;
          t.uv += s.uv;
        }
      }));
    }
    out[fx] = {};
    for (const role of Object.keys(sums).sort()) {
      const { world, uv } = sums[role];
      out[fx][role] = { world: sig(world), uv: sig(uv), ratio: sig(uv / world) };
    }
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = collect();
  if (process.argv.includes('--json')) console.log(JSON.stringify(data, null, 1));
  else {
    for (const [fx, roles] of Object.entries(data)) {
      console.log(fx);
      for (const [role, s] of Object.entries(roles)) console.log(`  ${role.padEnd(9)} world ${String(s.world).padStart(10)} uv ${String(s.uv).padStart(10)} ratio ${s.ratio}`);
    }
  }
}
