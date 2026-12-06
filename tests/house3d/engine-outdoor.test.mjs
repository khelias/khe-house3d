// Engine tests of the outdoor layers on the synthetic fixture: site, gates, ground and
// surroundings, car, lights, winter and future. The set-up is in engine-harness.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAYERS, THREE, createKit, BUILDERS, buildLayer, panelGrid, icicleLeds, spruce, model, options, makeCtx,
  buildAll, hexOf, partsOf, winterOf, futureItem, roofNormal
} from './engine-harness.mjs';

test('real style: the car casts only while fully shown', () => {
  const { byId } = buildAll({ ...options, style: 'real' });
  const body = byId.car.group.children.find(o => o.isMesh);
  assert.equal(body.castShadow, false);
  byId.car.api.setCar('parked');
  byId.car.update(0.016, 0.5);
  assert.equal(body.castShadow, false, 'half faded in');
  byId.car.update(1, 1);
  assert.equal(body.castShadow, true);
  byId.car.api.setCar('away');
  byId.car.update(0.016, 0.5);
  assert.equal(body.castShadow, false);
});

test('car: live while it drives in, not parked or away', () => {
  const { byId } = buildAll({ ...options, style: 'real' });
  assert.equal(byId.car.live, false);
  byId.car.api.setCar('arrive');
  assert.equal(byId.car.live, true);
  byId.car.api.setCar('parked');
  assert.equal(byId.car.live, false);
});

test('real style: paving and the carport floor carry the stones on world (x, z)', () => {
  const { ctx, byId } = buildAll({ ...options, style: 'real' });
  const paving = byId.site.group.children.filter(o => o.isMesh && o.material.color.getHexString() === hexOf(ctx.kit, 'paving'));
  assert.equal(paving.length, 3, 'the two pavings and the porch');
  paving.forEach(m => {
    assert.equal(m.material.map, ctx.kit.pavers());
    const pos = m.geometry.attributes.position, uv = m.geometry.attributes.uv, nor = m.geometry.attributes.normal;
    const top = Math.max(...Array.from({ length: pos.count }, (_, k) => pos.getY(k)));
    let n = 0;
    // the top face's vertices: at the top, facing up or down (the extrusion's caps), not the sides
    for (let k = 0; k < pos.count; k++) {
      if (Math.abs(pos.getY(k) - top) > 1e-6 || Math.abs(nor.getY(k)) < 0.99) continue;
      n++;
      assert.ok(Math.abs(uv.getX(k) - pos.getX(k)) < 1e-6 && Math.abs(uv.getY(k) - pos.getZ(k)) < 1e-6, 'top-face uv is world (x, z)');
    }
    assert.ok(n >= 4);
  });
  const floor = byId.building.group.children.find(o => o.userData.room === 'carport');
  assert.equal(floor.material.map, ctx.kit.pavers());
  floor.updateMatrixWorld(true);
  const pos = floor.geometry.attributes.position, uv = floor.geometry.attributes.uv, v = new THREE.Vector3();
  for (let k = 0; k < pos.count; k++) {
    v.fromBufferAttribute(pos, k).applyMatrix4(floor.matrixWorld);
    // float32 attributes: a few 1e-6 at 37 m
    assert.ok(Math.abs(uv.getX(k) - v.x) < 1e-4 && Math.abs(uv.getY(k) - v.z) < 1e-4, 'carport floor uv is world (x, z)');
  }
});

test('real style: bar fences on the street, mesh fences on the sides, no post at a gate post', () => {
  const { ctx, byId } = buildAll({ ...options, style: 'real' });
  const spans = partsOf(byId.site, 'bars');
  assert.ok(spans.length >= 2);
  let total = 0;
  spans.forEach(g => {
    const im = g.children.find(o => o.isInstancedMesh), len = g.children.find(o => !o.isInstancedMesh).geometry.parameters.width;
    assert.ok(Math.abs(g.position.z + 6) < 1e-9, 'along z -6');
    assert.ok(Math.abs(Math.sin(g.rotation.y)) < 1e-9, 'running along x');
    // n gaps of 0.12 m, n + 1 bars
    assert.ok(Math.abs(im.count - 1 - len / 0.12) <= 1, `${im.count} bars on ${len} m`);
    total += len;
  });
  const want = model.site.bar_fences.reduce((a, [p, q]) => a + Math.hypot(q[0] - p[0], q[1] - p[1]), 0);
  assert.ok(Math.abs(total - want) < 1e-6, 'the spans cover the bar fences');
  const gatePosts = model.site.gates.flatMap(g => [g.a, g.b]);
  const posts = partsOf(byId.site, 'post');
  assert.ok(posts.length > 6);
  posts.forEach(p => gatePosts.forEach(([x, z]) => assert.ok(Math.hypot(p.position.x - x, p.position.z - z) >= 0.05, `a post at ${x}, ${z}`)));
  const planes = partsOf(byId.site, 'mesh');
  assert.equal(planes.length, model.site.fences.length);
  planes.forEach(m => {
    assert.equal(m.material.map, ctx.kit.wireMesh());
    assert.ok(model.site.fences.some(([a, b]) => Math.hypot(m.position.x - (a[0] + b[0]) / 2, m.position.z - (a[1] + b[1]) / 2) < 1e-6), 'on a side segment');
  });
});

test('real style: the step, the planters and their plants', () => {
  const { ctx, byId } = buildAll({ ...options, style: 'real' });
  const steps = byId.site.group.children.filter(o => o.isMesh && o.material.color.getHexString() === hexOf(ctx.kit, 'stone'));
  assert.equal(steps.length, 1);
  assert.ok(Math.abs(steps[0].position.y + steps[0].geometry.parameters.height / 2 - 0.115) < 1e-9);
  const planters = partsOf(byId.site, 'planter');
  assert.equal(planters.length, 3);
  planters.forEach(p => assert.equal(p.castShadow, true));
  assert.deepEqual(planters.map(p => p.material.color.getHexString()), [hexOf(ctx.kit, 'frame'), hexOf(ctx.kit, 'cladding'), hexOf(ctx.kit, 'frame')]);
});

test('real style: the swing, its tower and slide, the sandpit and the trampoline', () => {
  const { byId } = buildAll({ ...options, style: 'real' });
  const sw = model.site.swing, L = byId.site;
  L.group.updateMatrixWorld(true);
  const legs = partsOf(L, 'leg');
  assert.equal(legs.length, 4 + 4 + 6, 'two A-frames, the tower and the trampoline');
  legs.forEach(l => assert.equal(Math.min(l.userData.ends[0][1], l.userData.ends[1][1]), 0));
  const [beam] = partsOf(L, 'beam');
  assert.ok(Math.abs(new THREE.Box3().setFromObject(beam).max.y - sw.height) < 1e-6, 'the beam top at height');
  const [chute] = partsOf(L, 'chute'), foot = chute.userData.ends[1];
  assert.ok(Math.hypot(foot[0] - sw.slide[0], foot[2] - sw.slide[1]) <= 0.15);
  // the chute lies flat across its slope
  const across = new THREE.Vector3(1, 0, 0).applyQuaternion(chute.quaternion);
  assert.ok(Math.abs(across.y) < 1e-6);
  // the tower is at the beam end nearer to the slide
  const [platform] = partsOf(L, 'platform');
  assert.ok(platform.position.z > sw.rect[3], 'past the end at z1');
  const [sand] = partsOf(L, 'sand'), ledges = partsOf(L, 'ledge');
  const topOf = o => new THREE.Box3().setFromObject(o).max.y;
  assert.ok(topOf(sand) < Math.min(...ledges.map(topOf)) - 0.05);
  const [net] = partsOf(L, 'net');
  assert.ok(net.material.transparent && net.material.opacity < 1 && !net.material.depthWrite);
  const b = new THREE.Box3().setFromObject(net), [x0, z0, x1, z1] = model.site.trampoline.rect;
  assert.ok(b.min.x >= x0 - 1e-6 && b.max.x <= x1 + 1e-6 && b.min.z >= z0 - 1e-6 && b.max.z <= z1 + 1e-6, 'the net inside the rect');
});

test('real style: a swing without slide along x, and a site without the new keys', () => {
  const m = structuredClone(model);
  m.site.swing = { rect: [6, -4, 9, -3.8], height: 2.2 };
  ['bar_fences', 'trampoline', 'planters', 'steps', 'sandpit'].forEach(k => delete m.site[k]);
  const { ctx } = makeCtx({ ...options, style: 'real' }, m);
  const L = buildLayer(BUILDERS[LAYERS.indexOf('site')], 'site', ctx);
  assert.ok(L);
  assert.equal(partsOf(L, 'chute').length, 0);
  assert.equal(partsOf(L, 'leg').length, 4);
  assert.equal(partsOf(L, 'bars').length, 0);
  assert.equal(partsOf(L, 'mesh').length, m.site.fences.length);
  const [beam] = partsOf(L, 'beam');
  assert.ok(Math.abs(beam.userData.ends[0][2] - beam.userData.ends[1][2]) < 1e-9, 'the beam runs along x');
  // with a slide on an x-axis swing, the climbing wall's width lies across the beam
  m.site.swing.slide = [10.5, -3];
  const L2 = buildLayer(BUILDERS[LAYERS.indexOf('site')], 'site', makeCtx({ ...options, style: 'real' }, m).ctx);
  const [wall] = partsOf(L2, 'wall');
  assert.ok(Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(wall.quaternion).z) > 0.99);
});

test('real style: the drive gate is bars and slides its width', () => {
  const { byId } = buildAll({ ...options, style: 'real' });
  const gate = byId.gates.api.driveGate(model.car.path);
  const leaf = gate.leaves[0].pivot.children[0];
  assert.ok(leaf.isGroup && leaf.children.some(o => o.isInstancedMesh));
  byId.gates.group.updateMatrixWorld(true);
  const before = leaf.getWorldPosition(new THREE.Vector3());
  assert.equal(byId.gates.live, false, 'closed at first');
  byId.gates.api.setGate(gate, 1);
  assert.equal(byId.gates.live, true);
  byId.gates.group.updateMatrixWorld(true);
  assert.ok(Math.abs(leaf.getWorldPosition(new THREE.Vector3()).distanceTo(before) - gate.w) < 1e-9);
});

test('pergola: live while the LED marker is on and until its glow has faded', () => {
  const { byId } = buildAll({ ...options, style: 'real' });
  const L = byId.pergola, led = { id: 'led', pos: [0, 0, 0], icon: 'light', role: 'pergola-light' };
  assert.equal(L.live, false);
  L.markers([{ ...led, state: 'on' }]);
  assert.equal(L.live, true);
  while (L.update(0.05, 0.2));
  L.markers([{ ...led, state: 'off' }]);
  L.update(0.05, 0.2);
  assert.equal(L.live, true, 'fading out');
  while (L.update(0.05, 0.2));
  assert.equal(L.live, false);
});

test('real style: the land beyond the lot darkens with the night', () => {
  const { ctx } = makeCtx({ ...options, style: 'real' });
  const L = buildLayer(BUILDERS[LAYERS.indexOf('ground')], 'ground', ctx);
  const out = L.group.children[0], day = out.material.color.clone();
  assert.ok(!L.update(0, 1), "the darkening is no animation");
  assert.ok(out.material.color.equals(day));
  ctx.state.night = 1;
  L.update(0, 1);
  assert.ok(Math.abs(out.material.color.r - day.r * 0.22) < 1e-9);
});

test('real style: the neighbours darken with the night, and the simple style has no update', () => {
  const { ctx } = makeCtx({ ...options, style: 'real' });
  const L = buildLayer(BUILDERS[LAYERS.indexOf('surroundings')], 'surroundings', ctx);
  const m = L.group.children[0].material, day = m.color.clone();
  assert.ok(!L.update(0, 1));
  assert.ok(m.color.equals(day));
  ctx.state.night = 1;
  L.update(0, 1);
  assert.ok(Math.abs(m.color.r - day.r * 0.45) < 1e-9);
  const simple = buildLayer(BUILDERS[LAYERS.indexOf('surroundings')], 'surroundings', makeCtx(options).ctx);
  assert.equal(simple.update, undefined);
});

test('real style: a house-sized near-rectangle neighbour gets a gable to its height, others stay blocks', () => {
  const sur = {
    buildings: [
      { outline: [[40, 0], [52, 0], [52, 8], [40, 8]], height: 6 },
      { outline: [[60, 0], [72, 0], [72, 4], [66, 4], [66, 10], [60, 10]], height: 6 },
      { outline: [[80, 0], [92, 0], [92, 8], [80, 8]], height: 12 },
      { outline: [[100, 0], [180, 0], [180, 30], [100, 30]], height: 8 }
    ],
    roads: []
  };
  const { ctx } = makeCtx({ ...options, style: 'real', surroundings: sur });
  const L = buildLayer(BUILDERS[LAYERS.indexOf('surroundings')], 'surroundings', ctx), hex = name => new THREE.Color(ctx.kit.REAL[name]).getHexString();
  const walls = L.group.children[0].material, top = m => { m.geometry.computeBoundingBox(); return m.geometry.boundingBox.max.y; };
  assert.equal(walls.color.getHexString(), hex('neighbour'), 'the walls come first');
  const roofs = L.group.children.filter(m => m.material.color.getHexString() === hex('neighbourRoof'));
  assert.equal(roofs.length, 1, 'only the house-sized rectangle has a roof');
  roofs[0].geometry.computeBoundingBox();
  const box = roofs[0].geometry.boundingBox;
  assert.ok(Math.abs(box.max.y - 6) < 1e-9, 'the ridge at the height');
  assert.ok(box.min.x < 40 && box.max.x > 52, 'the roof overhangs the walls');
  const n = roofs[0].geometry.attributes.normal;
  for (let i = 0; i < n.count; i++) assert.ok(n.getY(i) > 0, 'both slopes face up');
  // the gabled one's walls to the eaves (its 4 m half width at 30 degrees) and its end walls, the
  // L-shape, the tall block and the large low one to their heights
  const eaves = 6 - 4 * Math.tan(Math.PI / 6);
  assert.deepEqual(L.group.children.filter(m => m.material === walls).map(top).map(y => +y.toFixed(3)).sort((a, b) => a - b), [+eaves.toFixed(3), 6, 6, 8, 12]);
});

test('lights layer: a fixture, halo and pool per light, lit only at night, casting nothing', () => {
  const { ctx, byId } = buildAll({ ...options, style: 'real' });
  const L = byId.lights, of = part => L.group.children.filter(o => o.userData.part === part);
  // the site's lights and the lamp posts' heads
  const n = model.site.lights.length + model.site.props.filter(p => p.kind === 'lamp_post').length;
  assert.equal(n, 3);
  assert.deepEqual(['fixture', 'halo', 'pool'].map(p => of(p).length), [n, n, n]);
  L.group.traverse(o => assert.ok(!o.castShadow, 'casts nothing'));
  const wall = of('fixture').find(o => o.geometry.type === 'BoxGeometry'), { pos: [x, , z], face: [fx, fz] } = model.site.lights[1];
  const [dx, dz] = [wall.position.x - x, wall.position.z - z];
  assert.ok(dx * fx + dz * fz > 0 && Math.abs(dx * fz - dz * fx) < 1e-9, 'a wall light sits out from the wall along its face');
  of('pool').forEach(p => assert.ok(Math.abs(p.position.y - 0.14) < 1e-9, 'the pools lie over the decks and the step'));
  const settle = () => { for (let i = 0; i < 60; i++) L.update(0.05, 0.5); };
  settle();
  [...of('halo'), ...of('pool')].forEach(o => assert.equal(o.material.opacity, 0, 'nothing by day'));
  assert.equal(of('fixture')[0].material.emissiveIntensity, 0);
  ctx.state.night = 1;
  settle();
  [...of('halo'), ...of('pool')].forEach(o => assert.ok(o.material.opacity > 0, 'lit at night'));
  assert.ok(of('fixture')[0].material.emissiveIntensity > 1);
  const simple = buildAll().byId.lights;
  assert.equal(simple.group.children.length, 0, 'the simple style has no night');
  assert.equal(BUILDERS[LAYERS.indexOf('lights')].default(makeCtx(options, { ...model, site: { ...model.site, lights: [] } }).ctx), null);
});

test('site, trees and ground api: the hedges, tall plants and crowns as built, the ground\'s snow', () => {
  const { byId } = buildAll({ ...options, style: 'real' });
  const hedges = byId.site.api.hedges();
  assert.equal(hedges.length, model.site.hedges.length);
  const hedge = byId.site.group.children.find(o => o.geometry && o.geometry.type === 'BoxGeometry' && o.material.color.getHexString() === new THREE.Color(createKit(THREE, 'real').REAL.hedge).getHexString());
  assert.ok(Math.abs(hedge.geometry.parameters.height - hedges[0].height) < 1e-9 && Math.abs(hedge.geometry.parameters.depth - hedges[0].width) < 1e-9);
  assert.deepEqual(hedges[0].a, model.site.hedges[0][0]);
  const plants = byId.site.api.planters(), thujas = model.site.planters.filter(p => p.plant === 'thuja');
  assert.equal(plants.length, thujas.length);
  const column = byId.site.group.children.find(o => o.geometry && o.geometry.type === 'LatheGeometry');
  assert.deepEqual(column.geometry.parameters.points.map(v => [v.x, v.y]), plants[0].profile, 'the thuja is turned from its outline');
  assert.deepEqual(column.position.toArray(), plants[0].pos);
  const slabs = byId.site.api.slabs();
  assert.equal(slabs.length, model.site.paving.length + model.site.decks.length);
  assert.deepEqual(slabs.map(q => q.top), [...model.site.paving.map(() => 0.02), ...model.site.decks.map(() => 0.12)]);
  assert.deepEqual(buildAll().byId.site.api.planters(), [], 'the simple style has no plants');
  const crowns = byId.trees.api.crowns();
  assert.deepEqual(Object.keys(crowns).sort(), model.site.trees.map(t => t.id).sort());
  const t4 = model.site.trees.find(t => t.id === 't4'), crown = byId.trees.group.children.find(o => o.userData.part === 'crown' && o.position.x === t4.pos[0] && o.position.z === t4.pos[1]);
  assert.deepEqual(crowns.t4.centre, crown.position.toArray());
  assert.deepEqual(crowns.t4.radii, crown.scale.toArray());
  // the ground alone, so no winter layer has snowed on it
  const { ctx } = makeCtx({ ...options, style: 'real' });
  const G = buildLayer(BUILDERS[LAYERS.indexOf('ground')], 'ground', ctx), lawn = G.group.children[1].material, day = lawn.color.clone();
  G.api.snow(1);
  assert.ok(!lawn.color.equals(day) && lawn.color.r > day.r, 'the lawn whitens');
  const out = G.group.children[0].material;
  assert.equal(out.color.getHexString(), hexOf(ctx.kit, 'farSnow'), 'the land beyond the lot snows blue-grey by day');
  ctx.state.night = 1;
  G.update(0, 1);
  const night = new THREE.Color(ctx.kit.REAL.snow).multiplyScalar(0.22);
  assert.ok(['r', 'g', 'b'].every(c => Math.abs(out.color[c] - night[c]) < 1e-6), 'and back to the snow at night, darkened');
  G.api.snow(0);
  assert.ok(lawn.color.equals(day), 'snow(0) restores the lawn');
});

const partsUnder = (root, part) => { const out = []; root.traverse(o => { if (o.userData.part === part) out.push(o); }); return out; };

test('winter layer: icicle strands in the lift with their halo and wall wash, the post on the ground', () => {
  const { byId } = winterOf(), L = byId.winter, info = L.group.userData.winter;
  const paths = model.site.festive.icicles;
  assert.equal(info.icicles.length, paths.length);
  info.icicles.forEach((ic, i) => {
    assert.deepEqual([ic.leds, ic.length], [icicleLeds(paths[i].path, paths[i].drop).leds.length, icicleLeds(paths[i].path).length]);
    assert.ok(ic.leds > ic.length * 12, `path ${i}: a curtain, ${ic.leds} LEDs on ${ic.length.toFixed(2)} m`);
    assert.equal(ic.lift, !paths[i].ground);
  });
  const roofLeds = partsUnder(L.lift, 'icicles'), groundLeds = partsUnder(L.group, 'leds');
  assert.equal(roofLeds.length, 1);
  assert.equal(partsUnder(L.lift, 'icicles-halo')[0].geometry, roofLeds[0].geometry, 'the halo shares the LEDs\' points');
  assert.equal(partsUnder(L.lift, 'wash').length, 1);
  assert.equal(partsUnder(L.group, 'wash').length, 0, 'no wash for the post');
  // the wash lies on the wall behind the eave, and the open carport front gets none
  const wash = partsUnder(L.lift, 'wash')[0].geometry.attributes.position, [carport, eave] = paths;
  let onEave = 0;
  for (let i = 0; i < wash.count; i++) {
    const [x, z] = [wash.getX(i), wash.getZ(i)];
    assert.ok(!(x > carport.path[0][0] - 0.1 && x < carport.path[1][0] + 0.1 && z < carport.path[0][2] + 1), `wash at the carport front, ${x}, ${z}`);
    if (Math.abs(z - eave.path[0][2]) < 0.5) { onEave++; assert.ok(z > eave.path[0][2] + 0.05, `the eave wash is on the wall behind the cable, not at it (${z})`); }
  }
  assert.ok(onEave > 0, 'the eave has a wash');
  const roofCount = info.icicles.filter(ic => ic.lift).reduce((n, ic) => n + ic.leds, 0), postCount = info.icicles.filter(ic => !ic.lift).reduce((n, ic) => n + ic.leds, 0);
  assert.equal(roofLeds[0].geometry.attributes.position.count, roofCount);
  assert.equal(groundLeds[0].geometry.attributes.position.count, postCount + info.plants);
  // the post's LEDs stand on its line, the roof's hang under their path
  const post = paths.find(p => p.ground), pos = groundLeds[0].geometry.attributes.position;
  for (let i = 0; i < postCount; i++) assert.ok(Math.abs(pos.getX(i) - post.path[0][0]) < 1e-6 && Math.abs(pos.getZ(i) - post.path[0][2]) < 1e-6);
  const rp = roofLeds[0].geometry.attributes.position, top = Math.max(...paths.filter(p => !p.ground).flatMap(p => p.path.map(q => q[1])));
  for (let i = 0; i < rp.count; i++) assert.ok(rp.getY(i) <= top + 1e-6);
  assert.equal(partsUnder(L.lift, 'cable').length, 1);
  assert.equal(partsUnder(L.group, 'cable').length, 1);
});

test('icicleLeds: a strand every 0.18 m with an LED every 7 cm, the drop cycling, LEDs along a climb', () => {
  const level = icicleLeds([[0, 3, 0], [3, 3, 0]], 0.4);
  assert.equal(level.wires.length, 2 + 17 * 2, 'the cable and 17 strands');
  assert.equal(level.length, 3);
  assert.deepEqual(level.runs, [[[0, 3, 0], [3, 3, 0]]]);
  const drops = [];
  for (let i = 3; i < level.wires.length; i += 2) drops.push(Number((level.wires[i - 1][1] - level.wires[i][1]).toFixed(4)));
  assert.deepEqual(drops.slice(0, 6), [0.4, 0.22, 0.32, 0.14, 0.26, 0.4]);
  assert.equal(level.leds.length, drops.reduce((n, s) => n + Math.round(s / 0.07), 0));
  level.leds.forEach(([, y]) => assert.ok(y < 3 && y >= 3 - 0.4 - 1e-9));
  const climb = icicleLeds([[0, 1, 0], [0, 4, 0]]);
  assert.equal(climb.leds.length, 43);
  assert.equal(climb.wires.length, 2, 'no strands on a climb');
  assert.deepEqual(climb.runs, []);
  climb.leds.forEach(([x, , z]) => assert.ok(x === 0 && z === 0));
});

test('winter layer: a string round each thuja, no lights on the trees, glowing only at night', () => {
  const { ctx, byId } = winterOf(), L = byId.winter, info = L.group.userData.winter;
  const thujas = byId.site.api.planters();
  assert.ok(info.plants > 50 * thujas.length);
  // the string sits just outside the plant's outline, up to its top
  const pos = partsUnder(L.group, 'leds')[0].geometry.attributes.position, postCount = info.icicles.filter(ic => !ic.lift).reduce((n, ic) => n + ic.leds, 0);
  const [{ pos: [px, py, pz], profile }] = thujas, H = profile.at(-1)[1];
  for (let i = postCount; i < postCount + info.plants / thujas.length; i++) {
    const h = pos.getY(i) - py, r = Math.hypot(pos.getX(i) - px, pos.getZ(i) - pz);
    assert.ok(h >= 0 && h <= H && r > 0.02 && r < 0.4, `LED ${i} at ${h.toFixed(2)} m, ${r.toFixed(2)} m out`);
  }
  let treeLights = 0;
  byId.trees.group.traverse(o => { if (o.isPoints) treeLights++; });
  assert.equal(treeLights, 0);
  const all = part => [...partsUnder(L.group, part), ...partsUnder(L.lift, part === 'leds' ? 'icicles' : `icicles-${part.split('-')[1]}`)];
  const leds = all('leds').map(p => p.material), halos = all('leds-halo').map(p => p.material), wash = partsUnder(L.lift, 'wash')[0].material;
  const settle = () => { for (let i = 0; i < 80; i++) L.update(0.05, 0.5); };
  settle();
  const day = leds.map(m => [m.size, m.color.r]);
  halos.forEach(m => assert.equal(m.color.r, 0, 'no halo by day'));
  assert.equal(wash.color.r, 0, 'no wash by day');
  ctx.state.night = 1;
  settle();
  leds.forEach((m, i) => assert.ok(m.size > day[i][0] * 2 && m.color.r > day[i][1], 'glows at night'));
  halos.forEach(m => assert.ok(m.color.r > 0));
  assert.ok(wash.color.r > 0);
  [...leds, ...halos, wash].forEach(m => assert.equal(m.opacity, 1, 'the glow is never opacity'));
  assert.equal(L.update(0.05, 0.5), false, 'nothing moves once settled');
  ctx.state.night = 0;
  settle();
  leds.forEach((m, i) => assert.ok(Math.abs(m.size - day[i][0]) < 1e-3, 'back by day'));
  L.group.traverse(o => assert.ok(!o.castShadow, 'casts nothing'));
  L.lift.traverse(o => assert.ok(!o.castShadow, 'casts nothing'));
  assert.ok(!L.shades);
});

test('winter layer: a dressed Christmas tree on the floor, its string, baubles and star glowing at night', () => {
  const { ctx, byId } = winterOf(), L = byId.winter, [t] = model.site.festive.christmas_trees, [info] = L.group.userData.winter.trees;
  const s = spruce(t);
  assert.deepEqual(info, { leds: s.leds.length, baubles: s.baubles.length });
  assert.equal(s.tiers.length, 6);
  assert.ok(info.leds > 80 && info.baubles > 15, `${info.leds} LEDs, ${info.baubles} baubles`);
  // the rims narrow to the tip, which is the tree's height, inside its base
  s.tiers.forEach((tier, i) => i && assert.ok(tier.r < s.tiers[i - 1].r && tier.y > s.tiers[i - 1].y));
  assert.ok(Math.abs(s.tiers.at(-1).y + s.tiers.at(-1).h - t.height) < 1e-9);
  assert.equal(s.tiers[0].r, t.base / 2);
  [...s.leds, ...s.baubles.map(b => b.at)].forEach(([x, y, z]) => {
    assert.ok(Math.hypot(x - t.pos[0], z - t.pos[1]) <= t.base / 2 + 0.02 && y > 0 && y < t.height, `${x}, ${y}, ${z}`);
  });
  s.leds.forEach(([x, y, z]) => assert.ok(Math.abs(Math.hypot(x - t.pos[0], z - t.pos[1]) - s.radius(y) - 0.01) < 1e-9, 'the string lies on the outline'));
  assert.ok(s.star[1] > t.height);
  const tree = partsUnder(L.group, 'christmas-tree');
  assert.equal(tree.length, 1);
  assert.equal(partsUnder(L.lift, 'christmas-tree').length, 0, 'indoors, not in the lift');
  const leds = partsUnder(L.group, 'tree-leds')[0];
  assert.equal(leds.geometry.attributes.position.count, info.leds + 1, 'the string and the star');
  for (let i = 0; i < 80; i++) L.update(0.05, 0.5);
  const day = leds.material.size;
  ctx.state.night = 1;
  for (let i = 0; i < 80; i++) L.update(0.05, 0.5);
  assert.ok(leds.material.size > day * 2, 'the string glows at night');
  assert.deepEqual(spruce(t).leds, s.leds, 'seeded');
});

test('winter layer: two builds place every LED alike; the simple style has no toggle', () => {
  const a = winterOf().byId.winter, b = winterOf().byId.winter;
  const arr = L => [...partsUnder(L.group, 'leds'), ...partsUnder(L.lift, 'icicles')].map(p => Array.from(p.geometry.attributes.position.array));
  assert.deepEqual(arr(a), arr(b));
  const simple = buildAll().byId.winter;
  assert.equal(simple.toggle, undefined);
  assert.equal(simple.group.children.length, 0);
  const none = buildLayer(BUILDERS[LAYERS.indexOf('winter')], 'winter', makeCtx({ ...options, style: 'real' }, { ...model, site: { ...model.site, festive: undefined } }).ctx);
  assert.ok(none && none.toggle, 'the snow builds without festive');
  assert.equal(none.group.userData.winter.icicles.length, 0);
});

test('winter layer: snow on every roof and garage rect in the lift, caps, dust, and the ground\'s snow switched', () => {
  const { ctx, byId } = winterOf(), L = byId.winter;
  const roofSnow = partsUnder(L.lift, 'roof-snow'), garage = partsUnder(L.lift, 'garage-snow');
  assert.deepEqual(roofSnow.map(m => m.userData.roof).sort(), Object.keys(model.roofs).sort());
  assert.equal(garage.length, model.site.garage_roof.rects.length);
  [...roofSnow, ...garage].forEach(m => assert.ok(m.material.transparent, 'fades with the roof'));
  ['roof-snow', 'garage-snow', 'cap', 'dust'].flatMap(part => [...partsUnder(L.group, part), ...partsUnder(L.lift, part)])
    .forEach(m => assert.ok(m.receiveShadow && !m.castShadow, `${m.userData.part} takes shadows and casts none`));
  // a roof's snow lies on its slab's top
  const id = roofSnow[0].userData.roof, top = ctx.roof.top(id), p = roofSnow[0].geometry.attributes.position;
  for (let i = 0; i < p.count; i++) assert.ok(p.getY(i) >= top(p.getX(i)) - 1e-6 && p.getY(i) <= top(p.getX(i)) + 0.1);
  // the face turned up is the snow's top, not its bottom
  const n = roofSnow[0].geometry.attributes.normal;
  let up = 0;
  for (let i = 0; i < n.count; i++) if (n.getY(i) > 0.9) { up++; assert.ok(p.getY(i) > top(p.getX(i)) + 0.07, `vertex ${i} faces up at ${(p.getY(i) - top(p.getX(i))).toFixed(3)} over the slab`); }
  assert.ok(up >= 3);
  const caps = partsUnder(L.group, 'cap'), crownCaps = partsUnder(byId.trees.group, 'cap');
  assert.equal(caps.length, model.site.hedges.length + model.site.planters.filter(q => q.plant === 'thuja').length);
  assert.equal(crownCaps.length, model.site.trees.length);
  assert.equal(partsUnder(L.group, 'dust').length, model.site.paving.length + model.site.decks.length);
  const lawn = byId.ground.group.children[1].material, snowHex = new THREE.Color(ctx.kit.REAL.snow).getHexString();
  // mount() tells every switchable layer its starting state
  L.setOn(true);
  assert.equal(lawn.color.getHexString(), snowHex, 'the lawn is snowed while the layer is on');
  L.setOn(false);
  assert.notEqual(lawn.color.getHexString(), snowHex);
  assert.equal(partsUnder(byId.trees.group, 'winter')[0].visible, false, 'the crowns\' snow hides');
  L.setOn(true);
  assert.equal(lawn.color.getHexString(), snowHex);
});

test('winter layer: snow falls only with snowfall, never under reduced motion, and stops when off', () => {
  const still = winterOf().byId.winter;
  assert.equal(partsUnder(still.group, 'flakes').length, 0);
  for (let i = 0; i < 80; i++) still.update(0.05, 0.5);
  assert.equal(still.update(0.05, 0.5), false, 'nothing moves without snowfall');
  const { ctx } = makeCtx({ ...options, style: 'real', snowfall: true });
  ctx.reduceMotion = true;
  ['ground', 'site', 'trees'].forEach(id => BUILDERS[LAYERS.indexOf(id)].default(ctx));
  assert.equal(partsUnder(BUILDERS[LAYERS.indexOf('winter')].default(ctx).group, 'flakes').length, 0, 'none under reduced motion');
  const L = winterOf({ snowfall: true }).byId.winter, flakes = partsUnder(L.group, 'flakes')[0];
  assert.ok(flakes);
  const y0 = flakes.geometry.attributes.position.getY(0);
  assert.equal(L.update(0.05, 0.5), true);
  const y1 = flakes.geometry.attributes.position.getY(0);
  assert.ok(y1 < y0 || y1 > y0 + 5, 'the flake fell or wrapped to the top');
  for (let i = 0; i < 80; i++) L.update(0.05, 0.5);
  L.setOn(false);
  assert.equal(L.update(0.05, 0.5), false, 'an off layer keeps no frame loop going');
});

// a ray straight down onto [x, z]
const downAt = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0));

test('panelGrid: the orientation that holds more, rows centred, never more than asked', () => {
  const g = panelGrid(7.2, 3.6, 12);
  assert.equal(g.length, 12);
  assert.ok(g.every(p => p.long === 1.72), 'landscape on a tie');
  assert.equal(panelGrid(7.2, 3.6, 5).length, 5);
  assert.equal(panelGrid(3.5, 1.8, 3).filter(p => p.long === 1.13).length, 3, 'portrait holds three, landscape two');
  const u = g.map(p => p.u);
  assert.ok(Math.abs(Math.min(...u) + Math.max(...u)) < 1e-9, 'centred');
});

const GLOW_PARTS = ['bulbs', 'fixture', 'halo', 'pool'];
const VIOLET = new THREE.Color('#b37bff').getHexString();
for (const style of ['simple', 'real']) {
  test(`future layer (${style}): the panels lie on the roof inside their rectangle, ${style === 'real' ? 'every item in real materials with shadows' : 'every item an outlined see-through box'}`, () => {
    const { byId, ctx } = buildAll({ ...options, style });
    const L = byId.future;
    assert.ok(L && L.toggle);
    const pv = futureItem('pv'), top = ctx.roof.top(pv.roof);
    const [hw, hd] = [pv.size[0] / 2, pv.size[1] / 2];
    const panels = L.lift.children.filter(o => o.userData.panel);
    assert.equal(panels.length, pv.panels);
    const v = new THREE.Vector3();
    L.lift.updateMatrixWorld(true);
    panels.forEach(m => {
      const pa = m.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i);
        const under = v.y < 0;
        v.applyMatrix4(m.matrixWorld);
        assert.ok(Math.abs(v.x - pv.pos[0]) <= hw + 1e-6 && Math.abs(v.z - pv.pos[1]) <= hd + 1e-6, `inside the rectangle: ${v.x}, ${v.z}`);
        if (under) assert.ok(Math.abs(v.y - (top(v.x) + 0.05)) <= 0.01, `on the roof: ${v.y} against ${top(v.x)}`);
      }
    });
    let meshes = 0;
    [L.group, L.lift].forEach(root => root.traverse(o => {
      if (!o.isMesh || GLOW_PARTS.includes(o.userData.part)) return;
      meshes++;
      const mt = o.material, what = `${o.geometry.type} ${mt.color && mt.color.getHexString()}`;
      assert.notEqual(mt.color && mt.color.getHexString(), VIOLET, 'no violet');
      if (style === 'simple') {
        assert.ok(mt.transparent && mt.opacity < 1, `${what} see-through`);
        assert.equal(o.castShadow, false);
      } else if (mt.userData.role === 'glass') {
        assert.equal(o.castShadow, false, 'glass casts nothing');
      } else if (o.userData.part === 'pv-snow') {
        assert.ok(mt.transparent && mt.opacity === 1, 'pv snow fades with the roof');
        assert.equal(o.castShadow, false, 'snow casts nothing');
        assert.equal(o.receiveShadow, true, 'snow receives shadows');
      } else if (o.userData.lifted) {
        assert.ok(mt.transparent && mt.opacity === 1, `${what} lifted, transparent at opacity 1 so it fades with the roof`);
        assert.equal(o.castShadow, true);
      } else {
        assert.ok(!mt.transparent && mt.opacity === 1, `${what} opaque`);
        assert.equal(o.castShadow, true, `${what} casts`);
        assert.equal(o.receiveShadow, true, `${what} takes shadows`);
      }
    }));
    assert.ok(meshes > pv.panels + 4, 'every kind drew something');
  });
}

// the fixture's tub as an octagon on a deck with screens, a stove and walks, and a festoon whose
// posts two of the screen's posts stand on (made-up numbers, in the item's frame)
function withTub(rot = 0, opts = {}) {
  const m = structuredClone(model), tub = m.future.items.find(it => it.id === 'tub');
  Object.assign(tub, {
    rot, size: [1.8, 2.4], shape: 'octagon', deck: { size: [3.6, 3.6], offset: [-0.45, -0.05] }, screens: ['n', 'e'], stove: 'n',
    walks: [[-6, 0.2, -2.2, 1.2], [-3, 0.95, -2.2, 1.9]], walk_leds: [0]
  });
  m.future.items.push({
    id: 'festoon', kind: 'festoon', name: 'Garland', pos: tub.pos, rot, path: [[-6, 2.7, 2], [-3, 2.7, 0.5], [1.2, 2.75, -1.8]],
    posts: [[1.305, -1.805, 2.8], [1.305, 0.595, 2.8], [-6, 2, 2.8]], facts: []
  });
  const { ctx } = makeCtx({ ...options, style: 'real', ...opts }, m);
  const L = buildLayer(BUILDERS[LAYERS.indexOf('future')], 'future', ctx);
  L.group.updateMatrixWorld(true);
  return { m, ctx, L, tub, at: (dx, dz) => { const a = rot * Math.PI / 180; return [tub.pos[0] + dx * Math.cos(a) - dz * Math.sin(a), tub.pos[1] + dx * Math.sin(a) + dz * Math.cos(a)]; } };
}
const meshesOf = (L, id) => { const out = []; L.group.traverse(o => { if (o.isMesh && o.userData.feature === id) out.push(o); }); return out; };

test('future layer: a tub with a deck takes taps on the deck, a walk and the stove; the chimney tops at 3.3 m', () => {
  const { L, at } = withTub();
  for (const [what, [dx, dz]] of [['deck', [-1.7, 0]], ['walk', [-4, 0.7]], ['stove', [0, -2.8]]]) {
    assert.equal(L.hit(downAt(...at(dx, dz))).feature, 'tub', what);
  }
  let top = 0;
  meshesOf(L, 'tub').forEach(o => { top = Math.max(top, new THREE.Box3().setFromObject(o).max.y); });
  assert.ok(Math.abs(top - 3.3) < 1e-6, `chimney top ${top}`);
});

test('future layer: the screens are one InstancedMesh of boards per run, inside it, clear of the stove panel', () => {
  const { L, tub, at } = withTub();
  const runs = [];
  L.group.traverse(o => { if (o.isInstancedMesh && o.userData.part === 'boards') runs.push(o); });
  assert.equal(runs.length, 2);
  const [lo, hi] = [-0.45 - 1.8 + 0.045, -0.45 + 1.8 - 0.045], m4 = new THREE.Matrix4(), p = new THREE.Vector3();
  const north = runs.find(r => { r.getMatrixAt(0, m4); return Math.abs(p.setFromMatrixPosition(m4).z - (-0.05 - 1.8 + 0.045)) < 1e-6 && Math.abs(p.x - lo) < 1e-6; });
  assert.ok(north, 'the north run starts at its first post');
  const total = Math.floor((hi - lo) / 0.06 + 1e-9) + 1, gap = Math.floor((0.75 + 1.8 - 0.045 + 0.45) / 0.06) - Math.ceil((-0.75 + 1.8 - 0.045 + 0.45) / 0.06) + 1;
  assert.equal(north.count, total - gap, 'the boards beside the stove panel');
  runs.forEach(r => {
    for (const i of [0, r.count - 1]) {
      r.getMatrixAt(i, m4);
      p.setFromMatrixPosition(m4);
      const [x, z] = at(p.x, p.z);
      assert.ok(x > tub.pos[0] - 2.25 - 1e-6 && x < tub.pos[0] + 1.35 + 1e-6 && z > tub.pos[1] - 1.85 - 1e-6 && z < tub.pos[1] + 1.75 + 1e-6, 'inside the deck');
    }
  });
});

test('future layer: a festoon post under a screen post is drawn once, as tall as the festoon wants', () => {
  const { L, at } = withTub();
  const seen = new Map();
  L.group.traverse(o => {
    if (o.userData.part !== 'post') return;
    const w = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld), key = `${w.x.toFixed(2)},${w.z.toFixed(2)}`;
    seen.set(key, [...(seen.get(key) || []), o.geometry.parameters.height]);
  });
  seen.forEach((hs, key) => assert.equal(hs.length, 1, `${key} drawn once`));
  const shared = at(1.305, -1.805).map(v => v.toFixed(2)).join(',');
  assert.deepEqual(seen.get(shared), [2.8]);
  assert.deepEqual(seen.get(at(-6, 2).map(v => v.toFixed(2)).join(',')), [2.8], 'a festoon post of its own');
});

test('future layer: the festoon\'s bulbs and the walk\'s LED strip glow at night, not by day; a tap on its post gives it', () => {
  const { L, ctx, at } = withTub();
  const bulbs = [];
  L.group.traverse(o => { if (o.userData.part === 'bulbs') bulbs.push(o); });
  assert.equal(bulbs.length, 1);
  const leds = partsOf(L, 'fixture');
  assert.equal(leds.length, 2, 'both long edges of the lit walk');
  assert.equal(bulbs[0].visible, false);
  assert.equal(bulbs[0].material.emissiveIntensity, 0);
  ctx.state.night = 1;
  while (L.update(0.05, 0.5));
  assert.equal(bulbs[0].visible, true);
  assert.ok(bulbs[0].material.emissiveIntensity > 1);
  assert.ok(partsOf(L, 'halo').length >= 10 && partsOf(L, 'pool').length === 2);
  [...partsOf(L, 'halo'), ...partsOf(L, 'pool'), ...leds, bulbs[0]].forEach(o => assert.equal(o.castShadow, false));
  ctx.state.night = 0;
  while (L.update(0.05, 0.5));
  assert.equal(bulbs[0].visible, false);
  assert.equal(L.hit(downAt(...at(-6, 2))).feature, 'festoon');
});

test('future layer: a deck turned by rot 90 stands where the validator\'s corners put it', () => {
  const { L, tub, at } = withTub(90);
  let deck;
  L.group.traverse(o => { if (o.userData.part === 'deck') deck = o; });
  const box = new THREE.Box3().setFromObject(deck), corners = [[-2.25, -1.85], [1.35, -1.85], [1.35, 1.75], [-2.25, 1.75]].map(([x, z]) => at(x, z));
  const xs = corners.map(c => c[0]), zs = corners.map(c => c[1]);
  assert.ok(Math.abs(box.min.x - Math.min(...xs)) < 1e-6 && Math.abs(box.max.x - Math.max(...xs)) < 1e-6);
  assert.ok(Math.abs(box.min.z - Math.min(...zs)) < 1e-6 && Math.abs(box.max.z - Math.max(...zs)) < 1e-6);
  assert.ok(tub.rot === 90);
});

test('pergola: a warm pool lies on the terrace under each module while the LED is on, none by day, and nothing glows above', () => {
  const { byId } = buildAll({ ...options, style: 'real' });
  const L = byId.pergola, led = { id: 'led', pos: [0, 0, 0], icon: 'light', role: 'pergola-light' };
  const pools = partsOf(L, 'pool'), p = model.site.pergola, n = p.modules || 1;
  assert.equal(pools.length, n);
  assert.ok(pools.every(o => o.castShadow === false && o.receiveShadow === false));
  assert.equal(pools[0].material.opacity, 0);
  L.markers([{ ...led, state: 'on' }]);
  while (L.update(0.05, 0.5));
  assert.ok(pools[0].material.opacity > 0.2);
  pools.forEach((o, i) => {
    assert.ok(o.position.y < 0.5, 'on the terrace');
    assert.ok(o.position.x > p.rect[0] && o.position.x < p.rect[2] && o.position.z > p.rect[1] && o.position.z < p.rect[3], `under module ${i}`);
  });
  let sprites = 0;
  L.group.traverse(o => { if (o.isSprite) sprites++; });
  assert.equal(sprites, 0, 'no halo above the strip');
  L.markers([{ ...led, state: 'off' }]);
  while (L.update(0.05, 0.5));
  assert.ok(pools[0].material.opacity < 0.002, 'faded out');
});

// the fixture with wingN a gable, ridge along x at z 13, and the pv on its +z face
function onGable(slope, item) {
  const m = structuredClone(model);
  m.roofs.wingN = { kind: 'gable', ridge: 'x', rects: [[30, 3, 38, 23]], eave_y: 4, slope, thick: 0.3 };
  Object.assign(m.future.items.find(it => it.id === 'pv'), item);
  const { ctx } = makeCtx({ ...options, style: 'real' }, m);
  const L = buildLayer(BUILDERS[LAYERS.indexOf('future')], 'future', ctx);
  L.lift.updateMatrixWorld(true);
  return { m, ctx, panels: L.lift.children.filter(o => o.userData.panel) };
}

test('future layer: panels on a gable face lie on it, turned to its slope and edge to edge up it', () => {
  for (const [slope, item] of [[0.2, { pos: [34.013, 18.013], size: [7, 4], rot: 0, panels: 8 }], [1, { pos: [34.013, 20.013], size: [3.5, 1.7], rot: 0, panels: 4 }], [1, { pos: [34.013, 20.013], size: [1.7, 3.5], rot: 90, panels: 4 }]]) {
    const { m, ctx, panels } = onGable(slope, item), top = ctx.roof.top('wingN');
    const [hw, hd] = item.rot ? [item.size[1] / 2, item.size[0] / 2] : [item.size[0] / 2, item.size[1] / 2];
    assert.equal(panels.length, item.panels, `slope ${slope} rot ${item.rot}`);
    const n = roofNormal(m, 'wingN', item.pos), up = new THREE.Vector3(), v = new THREE.Vector3();
    assert.ok(n[2] > 0 && Math.abs(n[0]) < 1e-12, 'the +z face leans to +z');
    panels.forEach(p => {
      up.set(0, 1, 0).applyQuaternion(p.quaternion);
      assert.ok(Math.abs(up.x - n[0]) < 1e-9 && Math.abs(up.y - n[1]) < 1e-9 && Math.abs(up.z - n[2]) < 1e-9, `turned to the face: ${up.toArray()}`);
      const pa = p.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i);
        const under = v.y < 0;
        v.applyMatrix4(p.matrixWorld);
        assert.ok(Math.abs(v.x - item.pos[0]) <= hw + 1e-6 && Math.abs(v.z - item.pos[1]) <= hd + 0.03, `inside the rectangle: ${v.x}, ${v.z}`);
        if (under) assert.ok(Math.abs(v.y - top(v.x, v.z) - 0.05 * n[1]) <= 0.01 * slope + 0.01, `on the face: ${v.y} against ${top(v.x, v.z)}`);
      }
    });
    // up the slope the rows are a panel's short side and the 2 cm gap apart, not stretched by the
    // pitch; at 45 degrees that is what makes the second row fit
    const zs = [...new Set(panels.map(p => p.position.z.toFixed(6)))].map(Number).sort((a, b) => a - b);
    assert.equal(zs.length, 2);
    const along = (zs[1] - zs[0]) * Math.hypot(1, slope);
    assert.ok(Math.abs(along - 1.15) < 1e-6, `rows ${along} apart up the slope`);
  }
});

test('future layer: an unvalidated pv off a gable\'s faces is left out, not tilted', () => {
  assert.equal(onGable(0.2, { pos: [44.013, 18.013], size: [3.5, 2.4], rot: 0, panels: 2 }).panels.length, 0);
});

test('roofNormal: a gable face\'s normal at a plan point, straight up off the roof or without one', () => {
  const m = structuredClone(model);
  m.roofs.g = { kind: 'gable', ridge: 'x', rects: [[0, 0, 10, 10]], eave_y: 3, slope: 0.5, thick: 0.2 };
  m.roofs.h = { kind: 'hip', rects: [[0, 0, 10, 10]], eave_y: 3, slope: 0.5, thick: 0.2 };
  const south = roofNormal(m, 'g', [5, 2]), north = roofNormal(m, 'g', [5, 8]);
  assert.ok(Math.abs(Math.hypot(...south) - 1) < 1e-12);
  assert.ok(south[2] < 0 && north[2] > 0 && south[0] === 0 && Math.abs(north[2] / north[1] - 0.5) < 1e-12);
  assert.ok(roofNormal(m, 'h', [1, 5])[0] < 0 && roofNormal(m, 'h', [9, 5])[0] > 0, 'a hip\'s side faces');
  assert.deepEqual(roofNormal(m, 'g', [20, 5]), [0, 1, 0]);
  assert.deepEqual(roofNormal(m, 'g'), [0, 1, 0]);
});

test('future layer: a tap gives the item, the raised panels take none, an indoor item only with the roof off', () => {
  const { byId, ctx } = buildAll();
  const L = byId.future;
  L.group.updateMatrixWorld(true);
  L.lift.updateMatrixWorld(true);
  // the panels off their centre: an even count of columns and of rows leaves a gap there
  const off = id => (id === 'pv' ? 0.4 : 0), at = id => downAt(futureItem(id).pos[0] + off(id), futureItem(id).pos[1] + off(id));
  assert.equal(L.hit(at('pv')).feature, 'pv');
  assert.equal(L.hit(at('tub')).feature, 'tub');
  assert.equal(L.hit(at('greenhouse')).feature, 'greenhouse');
  assert.ok(L.hit(at('pv')).target.isMesh);
  ctx.state.roofFade = 0;
  assert.equal(L.hit(at('pv')), null, 'no PV tap under a raised, hidden roof');
  // the battery stands in a house room
  ctx.state.roofFade = 1;
  assert.equal(L.hit(at('battery')), null);
  ctx.state.mode = 'open';
  assert.equal(L.hit(at('battery')).feature, 'battery');
  assert.equal(L.hit(downAt(1, -5)), null);
});

test('future layer: a model without future builds nothing', () => {
  const m = { ...model };
  delete m.future;
  const { ctx } = makeCtx(options, m);
  assert.equal(BUILDERS[LAYERS.indexOf('future')].default(ctx), null);
  assert.equal(BUILDERS[LAYERS.indexOf('future')].default(makeCtx(options, { ...model, future: { items: [] } }).ctx), null);
});

// the fixture with one yard thing of each kind
const PROPS = [
  { id: 'bin_1', kind: 'bin', at: [30, -4], rot: 90 }, { id: 'mail_1', kind: 'mailbox', at: [31, -5] },
  { id: 'table_1', kind: 'garden_table', at: [20, 20], rot: 180 }, { id: 'pot_1', kind: 'pot', at: [22, 20] },
  { id: 'lamp_1', kind: 'lamp_post', at: [24, 20] }, { id: 'lamp_2', kind: 'lamp_post', at: [26, 20], rot: 270 }
];
const withProps = { ...model, site: { ...model.site, props: PROPS } };

test('props layer: each kind drawn where it stands, turned, casting, in Päris and Foto; nothing in simple', () => {
  for (const style of ['real', 'photo']) {
    const { byId } = buildAll({ ...options, style }, withProps);
    const items = byId.props.group.children;
    assert.deepEqual(items.map(g => g.userData.prop), PROPS.map(p => p.id), style);
    items.forEach((g, i) => {
      const p = PROPS[i];
      assert.deepEqual([g.position.x, g.position.z], p.at, p.id);
      // turned the way a future item turns
      assert.ok(Math.abs(g.rotation.y + ((p.rot || 0) * Math.PI) / 180) < 1e-9, `${p.id} turned`);
      // one mesh per material: the parts never move, so they are one draw each
      const mats = g.children.map(o => o.material);
      assert.ok(g.children.length > 0 && g.children.every(m => m.isMesh && m.castShadow && m.material.isMeshStandardMaterial), `${p.id} ${style}`);
      assert.equal(new Set(mats).size, mats.length, `${p.id} merged by material`);
    });
    // the table and chairs in one mesh of timber: Foto dresses them as wood
    assert.equal(items[2].children.length, 1);
    assert.equal(items[2].children[0].material.userData.role, 'timber');
  }
  assert.equal(buildAll({ ...options }, withProps).byId.props.group.children.length, 0, 'the simple style draws none');
  // a thing on a deck stands on its boards
  const deck = model.site.decks[0], ring = Array.isArray(deck[0]) ? deck : [[deck[0], deck[1]], [deck[2], deck[3]]];
  const on = [0, 1].map(k => ring.reduce((a, p) => a + p[k], 0) / ring.length);
  const decked = { ...model, site: { ...model.site, props: [{ id: 't', kind: 'garden_table', at: on }] } };
  assert.ok(Math.abs(buildAll({ ...options, style: 'real' }, decked).byId.props.group.children[0].position.y - 0.12) < 1e-9, 'on the deck');
  const none = { ...model, site: { ...model.site, props: [] } };
  assert.equal(buildAll({ ...options, style: 'real' }, none).byId.props, undefined, 'a model without props has no layer');
});

test('props layer: a lamp post\'s head glows at night through the lights layer, its pool under it', () => {
  const { byId, ctx } = buildAll({ ...options, style: 'real' }, withProps);
  const L = byId.lights, of = part => L.group.children.filter(o => o.userData.part === part);
  const n = model.site.lights.length;
  assert.equal(of('fixture').length, n + 2, 'one head per lamp post');
  assert.equal(of('pool').length, n + 2);
  const pool = of('pool')[n];
  assert.deepEqual([pool.position.x, pool.position.z], PROPS[4].at, 'the pool under the first lamp');
  const head = of('fixture')[n];
  assert.ok(head.position.y > 2 && head.position.x === 24, 'the head at the pole\'s top');
  L.update(1, 1);
  assert.equal(head.material.emissiveIntensity, 0, 'dark by day');
  ctx.state.night = 1;
  L.update(1, 1);
  assert.ok(head.material.emissiveIntensity > 0 && pool.visible && pool.material.opacity > 0, 'lit at night');
  // the lamps light even on a lot with no site.lights
  const bare = { ...withProps, site: { ...withProps.site, lights: [] } };
  assert.equal(buildAll({ ...options, style: 'real' }, bare).byId.lights.group.children.filter(o => o.userData.part === 'fixture').length, 2);
  // a lamp post on the deck: its head rises with its post
  const deck = model.site.decks[0], ring = Array.isArray(deck[0]) ? deck : [[deck[0], deck[1]], [deck[2], deck[3]]];
  const on = [0, 1].map(k => ring.reduce((a, p) => a + p[k], 0) / ring.length);
  const lit = (at, part) => buildAll({ ...options, style: 'real' }, { ...model, site: { ...model.site, lights: [], props: [{ id: 'l', kind: 'lamp_post', at }] } }).byId.lights.group.children.find(o => o.userData.part === part).position.y;
  const mid = 2.15 + 0.14 / 2;
  assert.ok(Math.abs(lit([24, 20], 'fixture') - mid) < 1e-9, 'on the ground');
  assert.ok(Math.abs(lit(on, 'fixture') - mid - 0.12) < 1e-9, 'the head on the deck');
});

// the real lights (PointLight and SpotLight) under a root
const realLightsOf = (...roots) => { const out = []; roots.forEach(r => r.traverse(o => { if (o.isPointLight || o.isSpotLight) out.push(o); })); return out; };
const FOTO = { style: 'photo', quality: 'high' };
// the festoon rule: one light per 5 m of path, at most four
const festoonLights = it => Math.min(4, Math.ceil(it.path.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - it.path[i][0], p[1] - it.path[i][1], p[2] - it.path[i][2]), 0) / 5));

test('real lights: Foto high holds the tub\'s, the festoon\'s and the pergola\'s, none casting, by day 0 and by night above 0', () => {
  const { m } = withTub();
  const { ctx, byId } = buildAll({ ...options, ...FOTO }, m);
  assert.equal(ctx.look.realLights, true);
  const tubLights = realLightsOf(byId.future.group), pergola = realLightsOf(byId.pergola.group), fest = m.future.items.find(it => it.kind === 'festoon');
  assert.equal(tubLights.length, 1 + festoonLights(fest));
  assert.equal(pergola.length, m.site.pergola.modules || 1);
  const all = [...tubLights, ...pergola];
  assert.ok(all.length <= 8);
  all.forEach(l => { assert.equal(l.castShadow, false); assert.equal(l.decay, 2); assert.equal(l.intensity, 0, 'off before the night'); });
  while (byId.future.update(0.05, 1)); // by day: the glows ease to 0
  tubLights.forEach(l => assert.equal(l.intensity, 0));
  ctx.state.night = 1;
  while (byId.future.update(0.05, 0.5));
  tubLights.forEach(l => assert.ok(l.intensity > 1, 'lit at night'));
  all.forEach(l => assert.equal(l.visible, true, 'never hidden, which would recompile every material'));
  // none is part of a glow, which dusk hides
  [byId.future, byId.pergola].forEach(L => L.group.traverse(o => { if (o.userData.part === 'halo' || o.userData.part === 'glow') assert.ok(!o.isLight); }));
  ctx.state.night = 0;
  while (byId.future.update(0.05, 0.5));
  tubLights.forEach(l => assert.equal(l.intensity, 0));
  all.forEach(l => assert.equal(l.visible, true, 'and by day'));
  // not a part of the glows, which by day are hidden
  [byId.future, byId.pergola].forEach(L => L.group.traverse(o => { if (o.isLight && ['fixture', 'halo', 'pool', 'glow', 'bulbs'].includes(o.userData.part)) assert.fail('a light tagged as a glow'); }));
  // the pergola's follow its LED marker
  const led = { id: 'led', pos: [0, 0, 0], icon: 'light', role: 'pergola-light' };
  while (byId.pergola.update(0.05, 0.5));
  pergola.forEach(l => assert.equal(l.intensity, 0, 'marker off'));
  byId.pergola.markers([{ ...led, state: 'on' }]);
  while (byId.pergola.update(0.05, 0.5));
  pergola.forEach(l => assert.ok(l.intensity > 5, 'marker on'));
  pergola.forEach(l => assert.equal(l.target.parent, byId.pergola.group, 'the target stands in the group'));
});

test('real lights: none in Foto low, with lights glow, in Päris or in Lihtne; a ninth request gets null', () => {
  const { m } = withTub();
  for (const o of [{ style: 'photo', quality: 'low' }, { ...FOTO, lights: 'glow' }, { style: 'real' }, { style: 'simple' }]) {
    const { ctx, byId } = buildAll({ ...options, ...o }, m);
    assert.equal(ctx.look.realLights, false, JSON.stringify(o));
    assert.equal(realLightsOf(...Object.values(byId).map(L => L.group)).length, 0, JSON.stringify(o));
    assert.equal(ctx.look.realLight(new THREE.PointLight()), null);
  }
  const { ctx } = makeCtx({ ...options, ...FOTO }, m);
  const got = Array.from({ length: 9 }, () => ctx.look.realLight(new THREE.PointLight()));
  assert.equal(got.filter(Boolean).length, 8);
  assert.equal(got[8], null);
});

test('the tub glows blue: the water\'s plane and the walls\' liner are glow parts, hidden by day', () => {
  const { L, ctx } = withTub();
  const glow = partsOf(L, 'glow');
  assert.equal(glow.length, 2, 'the water\'s glow and the liner');
  glow.forEach(o => { assert.equal(o.castShadow, false); assert.equal(o.visible, false); assert.equal(o.material.blending, THREE.AdditiveBlending); });
  ctx.state.night = 1;
  while (L.update(0.05, 0.5));
  glow.forEach(o => { assert.equal(o.visible, true); assert.ok(o.material.opacity > 0.5); });
  const water = meshesOf(L, 'tub').find(o => o.material.userData.role === 'water'), plane = glow.find(o => o.geometry.type === 'ShapeGeometry');
  assert.ok(plane.position.y > water.position.y && plane.position.y - water.position.y < 0.01, 'just over the water');
});

test('the walk\'s LED strip lies outside the slab\'s long edge, low on its face', () => {
  const { L, tub } = withTub();
  const walk = tub.walks[0], leds = partsOf(L, 'fixture');
  leds.forEach(led => {
    assert.ok(led.position.z < walk[1] || led.position.z > walk[3], `outside the walk: z ${led.position.z}`);
    assert.ok(led.position.x > walk[0] && led.position.x < walk[2]);
    assert.ok(led.position.y < 0.12, 'on the slab\'s face, under its top');
  });
});

test('the stove\'s heat panel is anthracite and the firewood rack is gone', () => {
  const { L } = withTub();
  const roles = meshesOf(L, 'tub').map(o => o.material.userData.role);
  assert.ok(!roles.includes('unit'), 'no panel in the unit colour');
  assert.ok(!roles.includes('timber'), 'no rack of timber beside the stove');
});

test('woodstore: builds in every style, the logs in two InstancedMeshes, a tap gives its id', () => {
  const m = structuredClone(model), g = m.future.items.find(it => it.id === 'greenhouse');
  m.future.items.push({ id: 'woodstore', kind: 'woodstore', name: 'Store', pos: [g.pos[0], g.pos[1] - 6], size: [2, 0.75], rot: 90, facts: [] });
  const at = [g.pos[0], g.pos[1] - 6];
  for (const style of ['simple', 'real', 'photo']) {
    const { ctx } = makeCtx({ ...options, style }, m), L = buildLayer(BUILDERS[LAYERS.indexOf('future')], 'future', ctx);
    L.group.updateMatrixWorld(true);
    const ms = meshesOf(L, 'woodstore');
    assert.ok(ms.length > 0, style);
    if (style !== 'simple') {
      const logs = partsOf(L, 'logs');
      assert.equal(logs.length, 2, 'bark sides and end grain');
      assert.ok(logs.every(o => o.isInstancedMesh && o.count > 60), `${logs.map(o => o.count)} logs`);
      let top = 0;
      ms.forEach(o => { top = Math.max(top, new THREE.Box3().setFromObject(o).max.y); });
      assert.ok(top > 1.7 && top < 2.1, `roof ${top}`);
    }
    assert.equal(L.hit(downAt(...at)).feature, 'woodstore', style);
  }
});

test('real style: decks carry the deckBoards texture on world (x, z), without 40 cm wireframe lines', () => {
  const { ctx, byId } = buildAll({ ...options, style: 'real' });
  const decks = byId.site.group.children.filter(o => o.isMesh && o.material.userData.role === 'deck');
  assert.equal(decks.length, model.site.decks.length);
  decks.forEach(m => {
    assert.equal(m.material.map, ctx.kit.deckBoards());
    const pos = m.geometry.attributes.position, uv = m.geometry.attributes.uv, nor = m.geometry.attributes.normal;
    const top = Math.max(...Array.from({ length: pos.count }, (_, k) => pos.getY(k)));
    let n = 0;
    for (let k = 0; k < pos.count; k++) {
      if (Math.abs(pos.getY(k) - top) > 1e-6 || Math.abs(nor.getY(k)) < 0.99) continue;
      n++;
      assert.ok(Math.abs(uv.getX(k) - pos.getX(k)) < 1e-6 && Math.abs(uv.getY(k) - pos.getZ(k)) < 1e-6);
    }
    assert.ok(n >= 4);
  });
});

test('lights layer: wall lights wash their facade up and down with glowing lenses and stay hidden by day', () => {
  const { ctx, byId } = buildAll({ ...options, style: 'real' });
  const L = byId.lights, of = part => L.group.children.filter(o => o.userData.part === part);
  const walls = model.site.lights.filter(l => l.kind === 'wall').length;
  assert.equal(of('wash').length, walls * 2, 'an up and a down wash per wall light');
  assert.equal(of('lens').length, walls * 2, 'top and bottom lenses per wall light');
  for (let i = 0; i < 60; i++) L.update(0.05, 0.5);
  of('wash').forEach(w => { assert.equal(w.visible, false); assert.equal(w.material.opacity, 0); });
  ctx.state.night = 1;
  for (let i = 0; i < 60; i++) L.update(0.05, 0.5);
  of('wash').forEach(w => { assert.equal(w.visible, true); assert.ok(w.material.opacity > 0.5); });
});

test('winter PV snow toggles with the winter layer and sits on the panels in the lift', () => {
  const { byId } = buildAll({ ...options, style: 'real', layers: { winter: true } });
  const pvSnow = byId.future.lift.children.find(o => o.userData.part === 'pv-snow');
  assert.ok(pvSnow, 'pv-snow group exists in future lift');
  const pv = model.future.items.find(it => it.kind === 'pv');
  assert.equal(pvSnow.children.length, pv.panels, 'one snow cushion per panel');
  byId.winter.setOn(false);
  assert.equal(pvSnow.visible, false, 'hidden outside winter');
  byId.winter.setOn(true);
  assert.equal(pvSnow.visible, true, 'shown in winter');
});

test('octagon tub: dark wood staves outside, glossy dark liner with bench inside, rippled water', () => {
  const { ctx, L } = withTub();
  const tubMeshes = meshesOf(L, 'tub');
  const wood = tubMeshes.find(m => m.material.userData.role === 'tubWood');
  const liners = tubMeshes.filter(m => m.material.userData.role === 'tubLiner');
  const water = tubMeshes.find(m => m.material.userData.role === 'water');
  assert.ok(wood && wood.material.map === ctx.kit.tubStaves(), 'outer staves carry tubStaves map');
  assert.ok(liners.length >= 4, 'inner wall, submerged bench, floor and rim in tubLiner');
  assert.ok(liners.every(m => m.material.roughness < 0.25), 'glossy dark interior');
  assert.ok(water && water.material.normalMap === ctx.kit.waterNormal() && water.material.transparent, 'rippled semi-transparent water');
});
