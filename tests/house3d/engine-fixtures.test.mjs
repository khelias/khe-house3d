// Engine tests on the synthetic fixture's indoor lamps (geometry.fixtures, scene/layers/fixtures.js):
// a body for each lamp on its storey, the unbound ones lit only at night unless their night is false,
// a bound one following its marker, and none in the simple style. The upper storey's lamp is in
// engine-storeys.test.mjs. The set-up is in engine-harness.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { E, buildAll, options, model, loadModel } from './engine-harness.mjs';

const { FINISH, BACK, SHADE_H } = await import(new URL('scene/layers/fixtures.js', E));

const real = (m = model) => buildAll({ ...options, style: 'real' }, m);
const partsOf = (L, id, part) => { const out = []; L.group.traverse(o => { if (o.userData.fixture === id && (!part || o.userData.part === part)) out.push(o); }); return out; };
// the lamp's glow as its drawn parts show it: the brightest glow colour, halo or shade
function glowOf(L, id) {
  let g = 0;
  partsOf(L, id).forEach(o => {
    const m = o.material;
    if (o.userData.part === 'fixture' && m.emissive && m.emissive.getHex()) g = Math.max(g, m.emissiveIntensity);
    else if (o.userData.part !== 'fixture' && o.userData.part !== 'cord' && o.visible) g = Math.max(g, m.color.r);
  });
  return g;
}
// eases to the goal: k = 1 reaches it in one step, the second reports it still
const settle = L => { L.update(0.016, 1); L.update(0.016, 1); };

test('fixtures layer: a body for each lamp at its pos, on the ground storey, casting nothing', () => {
  const L = real().byId.fixtures;
  assert.equal(L.id, 'fixtures');
  for (const f of model.fixtures) {
    const bodies = partsOf(L, f.id, 'fixture');
    assert.ok(bodies.length >= 1, `${f.id} has a body`);
    bodies.forEach(o => assert.equal(o.parent, L.group, `${f.id} is with the ground storey's contents`));
    // the body at pos: the washer's cylinder, the spot's head; the pendant's dome hangs from its centre
    const at = bodies.find(o => Math.abs(o.position.x - f.pos[0]) < 1e-6 && Math.abs(o.position.z - f.pos[2]) < 1e-6);
    assert.ok(at, `${f.id}: a body at its plan position`);
  }
  L.group.traverse(o => assert.ok(!o.castShadow, 'nothing casts'));
  // the washer's two washes lie on the wall face, not out at the body
  const wash = model.fixtures.find(f => f.kind === 'wall_updown');
  const washes = partsOf(L, wash.id, 'wash');
  assert.equal(washes.length, 2);
  washes.forEach(o => assert.ok(Math.abs(o.position.z - (wash.pos[2] - wash.face[1] * BACK.wall_updown)) < 0.01, 'on the wall'));
  // the pendant's cord reaches the storey's cut
  const pendant = model.fixtures.find(f => f.kind === 'pendant');
  const [cord] = partsOf(L, pendant.id, 'cord');
  assert.ok(Math.abs(cord.position.y + cord.scale.y / 2 - model.ceiling) < 1e-6, 'the cord ends at the cut');
});

test('fixtures layer: an unbound lamp glows only at night, one with night false never', () => {
  const { ctx, byId } = real(), L = byId.fixtures;
  const pendant = model.fixtures.find(f => f.kind === 'pendant' && f.night !== false);
  const spot = model.fixtures.find(f => f.night === false);
  L.markers([]);
  settle(L);
  assert.equal(glowOf(L, pendant.id), 0, 'unlit by day');
  partsOf(L, pendant.id, 'halo').forEach(o => assert.ok(!o.visible, 'its halo is not drawn by day'));
  ctx.state.night = 1;
  settle(L);
  assert.ok(glowOf(L, pendant.id) > 0, 'lit at night');
  partsOf(L, pendant.id, 'halo').forEach(o => assert.ok(o.visible, 'its halo shows at night'));
  assert.equal(glowOf(L, spot.id), 0, 'night false stays dark at night');
});

test('fixtures layer: a bound lamp follows its marker\'s state and level, by day and at night', () => {
  const { ctx, byId } = real(), L = byId.fixtures;
  const bound = model.fixtures.find(f => model.devices.some(d => d.fixture === f.id));
  L.markers([{ id: 'x', fixture: bound.id, state: 'on' }]);
  settle(L);
  const full = glowOf(L, bound.id);
  assert.ok(full > 0, 'on by day glows');
  L.markers([{ id: 'x', fixture: bound.id, state: 'on', level: 0.5 }]);
  settle(L);
  assert.ok(Math.abs(glowOf(L, bound.id) - full / 2) < 1e-6, 'at its level');
  ctx.state.night = 1;
  L.markers([{ id: 'x', fixture: bound.id, state: 'off', level: 1 }]);
  settle(L);
  assert.equal(glowOf(L, bound.id), 0, 'bound and off stays dark at night');
  // a marker that names no lamp leaves the lamps to the night
  L.markers([{ id: 'y', state: 'on' }]);
  settle(L);
  assert.ok(glowOf(L, bound.id) > 0, 'unbound again, it glows at night');
});

test('fixtures layer: the brightest of several lights wins, a wash stops at the cut, a lamp it cannot draw is left out', () => {
  const { byId } = real(), L = byId.fixtures;
  const bound = model.fixtures.find(f => f.kind === 'wall_updown');
  L.markers([{ id: 'a', fixture: bound.id, state: 'on', level: 0.8 }, { id: 'b', fixture: bound.id, state: 'off' }]);
  settle(L);
  const both = glowOf(L, bound.id);
  L.markers([{ id: 'a', fixture: bound.id, state: 'on', level: 0.8 }]);
  settle(L);
  assert.equal(both, glowOf(L, bound.id), 'an off light does not darken it');
  // a washer high on the wall: its upward wash ends at the cut, the downward one keeps its length
  const high = { ...model, fixtures: model.fixtures.map(f => (f === bound ? { ...f, pos: [f.pos[0], 2.3, f.pos[2]] } : f)) };
  const [up, down] = partsOf(real(high).byId.fixtures, bound.id, 'wash');
  assert.ok(Math.abs(up.position.y + up.scale.y * 0.7 - model.ceiling) < 1e-6, 'up to the cut');
  assert.equal(down.scale.y, 1);
  // an unknown kind and a wall lamp without face are left out, the rest still drawn
  const odd = { ...model, fixtures: [...model.fixtures, { id: 'x', kind: 'floor_lamp', pos: [28, 1, 18], finish: 'black' }, { id: 'y', kind: 'wall_spot', pos: [28, 1, 18], finish: 'white' }] };
  const O = real(odd).byId.fixtures;
  assert.ok(O, 'the layer builds');
  assert.equal(partsOf(O, 'x').length + partsOf(O, 'y').length, 0);
  model.fixtures.forEach(f => assert.ok(partsOf(O, f.id, 'fixture').length, f.id));
});

test('fixtures layer: none in the simple style, nothing without fixtures, the same in the demo house', () => {
  assert.equal(buildAll().byId.fixtures, undefined, 'the simple style has no indoor lamps');
  const bare = { ...model };
  delete bare.fixtures;
  assert.equal(real(bare).byId.fixtures, undefined);
  const demo = loadModel('fixture-demo.md');
  const L = real(demo).byId.fixtures;
  assert.deepEqual([...new Set(demo.fixtures.map(f => f.kind))].sort(), ['pendant', 'wall_spot', 'wall_updown']);
  demo.fixtures.forEach(f => assert.ok(partsOf(L, f.id, 'fixture').length, f.id));
});

test('fixtures layer: its finishes, wall offsets and shade are the validator\'s', () => {
  const py = fileURLToPath(new URL('../../scripts/house3d_model.py', import.meta.url));
  const m = JSON.parse(execFileSync('python3', ['-I', '-c',
    'import importlib.util, json, sys; s = importlib.util.spec_from_file_location("m", sys.argv[1]); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); print(json.dumps([m.FIXTURE_FINISHES, m.FIXTURE_BACK, m.PENDANT_HALF, m.SURFACES, list(m.FIXTURE_KINDS)]))', py], { encoding: 'utf-8' }));
  const [finishes, back, half, surfaces, kinds] = m;
  assert.deepEqual(FINISH, finishes);
  assert.deepEqual(BACK, back);
  assert.equal(SHADE_H / 2, half);
  Object.values(FINISH).forEach(s => assert.ok(surfaces.includes(s), `${s} is a surface`));
  assert.deepEqual(kinds.filter(k => !BACK[k]), ['pendant'], 'every wall kind has its offset');
});
