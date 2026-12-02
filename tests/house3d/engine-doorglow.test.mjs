// Engine tests of the open door's glow (scene/layers/doorglow.js): a 'door' marker in 'alert' lights
// the exterior door opening nearest to it on its storey, within 1.6 m, and nothing else; api.lit()
// gives the point the overlay draws its ghost at, null while the opening's band is lifted away.
// The set-up is in engine-harness.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAll, options, model, loadModel, rootsOf, settle } from './engine-harness.mjs';

const demo = loadModel('fixture-demo.md');
const storeysHouse = loadModel('fixture-storeys.md');
const glowOf = (m, o = {}) => buildAll({ ...options, ...o }, m);
// a device's marker as the card makes it for an open door
const doorMarker = (m, entity, state = 'alert') => {
  const d = m.devices.find(x => x.entity === entity);
  return { id: d.entity, pos: d.pos, icon: 'door', room: d.room, state, pulse: state === 'alert' };
};
const litGroups = L => { const out = []; rootsOf(L).forEach(r => r.traverse(o => { if (o.userData.part === 'doorglow' && o.visible) out.push(o); })); return out; };
const near = (a, [x, z], d = 0.01) => Math.hypot(a[0] - x, a[2] - z) < d;
// every door or glass door opening, as [x, z]
const allDoors = m => m.walls.flatMap(w => {
  const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1], len = Math.hypot(dx, dz);
  return (w.openings || []).filter(o => o.kind === 'door' || o.kind === 'glassdoor').map(o => [w.a[0] + dx / len * o.c, w.a[1] + dz / len * o.c]);
});

test('doorglow: the demo house\'s front door alert lights that opening and no other', () => {
  for (const style of [undefined, 'real', 'photo']) {
    const L = glowOf(demo, { style }).byId.doorglow;
    assert.ok(L, `${style || 'simple'} builds it`);
    const m = doorMarker(demo, 'binary_sensor.test_front_door');
    L.markers([m]);
    assert.equal(settle(L), false, 'eased');
    const lit = litGroups(L);
    assert.equal(lit.length, 1, 'one opening lit');
    assert.ok(near(lit[0].position.toArray(), [8.7, 1.2]), 'the front door\'s');
    const at = L.api.lit(m.id);
    assert.ok(near(at, [8.7, 1.2]));
    assert.ok(Math.abs(at[1] - 2.1 * 0.6) < 1e-6, 'at 0.6 of the door\'s height');
    // the outline and the halo draw over everything, the pane in the opening does not
    lit[0].traverse(o => {
      if (o.userData.part === 'outline' || o.userData.part === 'halo') assert.equal(o.material.depthTest, false, o.userData.part);
      if (o.userData.part === 'pane') assert.equal(o.material.depthTest, true);
    });
  }
});

test('doorglow: a door alert 2 m from every opening lights none, and lit() is null', () => {
  const L = glowOf(demo).byId.doorglow;
  const pos = [4.5, 1.1, -1.5];
  allDoors(demo).forEach(d => assert.ok(Math.hypot(d[0] - pos[0], d[1] - pos[2]) >= 2, 'the point is 2 m from every opening'));
  L.markers([{ id: 'far', pos, icon: 'door', state: 'alert' }]);
  settle(L);
  assert.equal(litGroups(L).length, 0);
  assert.equal(L.api.lit('far'), null);
});

test('doorglow: the test house\'s front door marker lights the exterior door, not the inner door 1.56 m away', () => {
  const L = glowOf(model).byId.doorglow;
  const m = doorMarker(model, 'binary_sensor.test_front_door');
  assert.ok(Math.abs(Math.hypot(33.2 - m.pos[0], 5.8 - m.pos[2]) - 1.56) < 0.01, 'the inner door is 1.56 m away');
  L.markers([m]);
  settle(L);
  const lit = litGroups(L);
  assert.equal(lit.length, 1);
  assert.ok(near(lit[0].position.toArray(), [32.3, 4.0]), 'the exterior door');
});

test('doorglow: an idle door or an alert that is not a door lights nothing; two open doors light two', () => {
  const L = glowOf(demo).byId.doorglow;
  const front = doorMarker(demo, 'binary_sensor.test_front_door'), terrace = doorMarker(demo, 'binary_sensor.test_terrace_door');
  L.markers([{ ...front, state: 'idle' }, { ...terrace, icon: 'motion' }]);
  settle(L);
  assert.equal(litGroups(L).length, 0);
  assert.equal(L.api.lit(front.id), null);
  L.markers([front, terrace]);
  settle(L);
  const lit = litGroups(L);
  assert.equal(lit.length, 2);
  assert.ok(lit.some(g => near(g.position.toArray(), [8.7, 1.2])) && lit.some(g => near(g.position.toArray(), [11.7, 10])), 'the front and the terrace door');
  // closing one clears its glow
  L.markers([terrace]);
  settle(L);
  assert.equal(litGroups(L).length, 1);
  assert.equal(L.api.lit(front.id), null);
});

test('doorglow: an upper storey\'s door is in that storey\'s band, and lit() is null while it is lifted', () => {
  const { ctx, byId } = glowOf(storeysHouse, { style: 'real' }), L = byId.doorglow;
  // storey 2's contents are in band 1, which lifts when storey 1 or a lower one is shown
  const m = { id: 'upper', pos: [5.0, 3.9, 5.3], icon: 'door', room: 'bedroom', state: 'alert' };
  L.markers([m]);
  assert.equal(settle(L), false);
  const [g] = litGroups(L);
  assert.ok(g && near(g.position.toArray(), [5, 5.5]), 'the upper door');
  assert.equal(g.parent, L.lifts[1], 'in storey 2\'s band');
  assert.ok(Math.abs(g.position.y - 2.9) < 1e-6, 'on its floor');
  assert.ok(L.api.lit(m.id));
  // the same marker without a room finds its storey by its height; on the ground it lights nothing
  L.markers([{ ...m, room: undefined }]);
  assert.ok(L.api.lit(m.id), 'by its height');
  L.markers([{ ...m, room: undefined, pos: [5.0, 1.1, 5.3] }]);
  assert.equal(L.api.lit(m.id), null, 'a ground storey marker under it');
  // lifted: no ghost, and the glow eases out; back: lit again
  L.markers([m]);
  ctx.state.fades[1] = 0.5;
  assert.equal(L.api.lit(m.id), null);
  assert.equal(settle(L), false);
  assert.equal(litGroups(L).length, 0, 'not drawn while lifted');
  ctx.state.fades[1] = 1;
  assert.ok(L.api.lit(m.id));
  assert.equal(settle(L), false);
  assert.equal(litGroups(L).length, 1, 'lit again once its storey is back');
});

test('doorglow: it eases in, colour and halo, and leaves each mesh\'s opacity to the band fade', () => {
  const L = glowOf(demo, { style: 'photo' }).byId.doorglow;
  const m = doorMarker(demo, 'binary_sensor.test_front_door');
  assert.equal(L.live, false, 'nothing glows before');
  L.markers([m]);
  assert.equal(L.live, true, 'busy from the alert on');
  assert.equal(L.update(0.05, 0.2), true, 'still easing');
  const [g] = litGroups(L);
  const pane = g.children.find(o => o.userData.part === 'pane').material, halo = g.children.find(o => o.userData.part === 'halo').material;
  const opacity = pane.opacity;
  assert.ok(pane.color.r > 0 && pane.color.r < 1, 'partway red');
  assert.ok(halo.opacity > 0 && halo.opacity < 0.9);
  assert.equal(settle(L), false);
  assert.equal(pane.opacity, opacity, 'the pane\'s opacity unchanged');
  assert.equal(pane.color.r, 1);
  L.markers([]);
  L.update(0.05, 0.2);
  assert.equal(L.live, true, 'still busy while it fades out');
  settle(L);
  assert.equal(L.live, false);
  assert.equal(g.visible, false, 'a dark opening is not drawn');
});

test('doorglow: a house with no exterior door, or only panel walls, builds none', () => {
  const bare = { ...demo, walls: demo.walls.map(w => ({ ...w, openings: (w.openings || []).filter(o => o.kind === 'window') })) };
  assert.equal(glowOf(bare).byId.doorglow, undefined);
  // a panel wall (the carport's) is never exterior, however thick
  const panels = { ...demo, walls: demo.walls.map(w => ({ ...w, finish: 'panel' })) };
  assert.equal(glowOf(panels).byId.doorglow, undefined);
});
