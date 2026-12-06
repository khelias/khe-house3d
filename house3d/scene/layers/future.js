// The future: things the house does not have yet (model.future, the private layer), drawn in
// place in the house's real materials with shadows, so they read as the thing they would be:
// rooftop PV, an EV charger, a home battery, a greenhouse, a firewood store, a hot tub (round, or an
// octagon with a deck, slatted screens, a stove and walks) and a festoon of bulbs. In Foto at the high
// tier the octagon tub (a blue light over its water) and the festoon (warm lights along its wire) hold
// real-time lights from look.realLight, which change only their intensity with the night. What marks a plan is the
// layer's toggle and the card's sheet, not the look. The PV panels lie on their roof (a shed roof
// or a hip or gable face) in the lift, so they rise and fade with it; the rest stand on the ground.
// The simple style draws an outlined see-through box per mesh. A tap on an item is { feature: id }.
const PANEL = [1.72, 1.13], PANEL_GAP = 0.02; // as scripts/house3d_model.py's PANEL and PANEL_GAP
const PANEL_T = 0.04, PANEL_LIFT = 0.05, PANEL_RIM = 0.015; // a panel's thickness, its underside this far over the roof, the frame's rim
const SIZE = { greenhouse: [3, 4], woodstore: [2, 0.75], tub: [2, 2] };
const EAVES = 1.8, RIDGE = 2.4, BAR = 0.05, SILL = [0.15, 0.08]; // the greenhouse, its timber sill's height and width
// the round hot tub, a wood-fired one: staves widening to the rim, two steel hoops, the water a
// hand under the rim, the stove's chimney at the back and a step at the front
const TUB = { h: 1.05, flare: 0.94, wall: 0.06, floor: 0.12, water: 0.87, hoops: [0.22, 0.85], pipe: 0.06, chimney: 1.0, step: [0.7, 0.42, 0.4] };
// the octagonal tub: rim over the deck, bottom under the ground, the water under the rim; the deck
// and the walks (the house deck's height) it sits in, the screens and the stove beside them
const OCT = { rim: 0.89, bottom: -0.25, water: 0.16, wall: 0.06, lip: [0.035, 0.03], bench: 0.34, benchDrop: 0.44, floorDrop: 0.82 };
const PANEL_SNOW = { t: 0.045, inset: 0.03 };
const DECK = { top: 0.295, walk: 0.12, step: 0.3, nudge: 0.0005 };
const SCREEN = { h: 2.0, post: 0.09, inset: 0.045, every: 1.2, board: [0.095, 0.02], pitch: 0.06, rail: [0.1, 0.06], panel: 1.5, joint: 0.1 };
const STOVE = { size: [0.4, 0.68, 0.665], out: 0.6, pad: [0.6, 1.15, 0.03], pipe: 0.075, top: 3.3, cap: 0.1, flue: 0.12, pipes: [[0.12, 0.45], [-0.12, 0.6]], pipeR: 0.025 };
const BENCH = [1.2, 0.4, 0.42, 0.3];
// the festoon: a wire sagging 0.025 per metre of span and 0.08 m, bulbs every half metre hanging
// under it, a post's arm for a point within ARM metres of it
const FEST = { sag: 0.025, sag0: 0.08, every: 0.5, drop: 0.09, bulb: 0.04, wire: 0.01, post: 0.09, arm: 0.5, bar: 0.04 };
const LED = { w: 0.03, h: 0.02, pool: 1.1, poolY: 0.03 };
// the tub's blue: the water's glow plane over it and the liner on the inner walls, from the water up
// to LINER.top under the rim and LINER.in inside the wall; its real light over the rim at full night
const BLUE = { plane: 0.003, opacity: 0.9, light: '#3f9dff', power: 6, reach: 5, over: 0.06 };
const LINER = { top: 0.005, in: 0.004 };
// the festoon's real lights: at most FEST_LIGHT.most, one per FEST_LIGHT.every metres of path, under the wire
const FEST_LIGHT = { color: '#ffc27a', power: 7, reach: 7, every: 5, most: 4, under: 0.3 };
// the firewood store (front to -z, back against what it leans on): posts, a sill, a lean-to roof and
// the logs stacked to LOGS.top
const STORE = { post: 0.07, front: 1.75, back: 1.95, inset: 0.05, sill: 0.15, sillT: 0.05, roofT: 0.04, over: [0.25, 0.1] };
const LOGS = { r: 0.065, top: 1.45, led: [0.05, 0.03] };
const WARM = '#ffcf8a', GLOW = 2.2, HALO = 0.45, HALO_OPACITY = 0.48, POOL_OPACITY = 0.38;
const CHARGER = { post: 1.2, w: 0.3, h: 0.45, d: 0.15 };
const BATTERY = [0.6, 1.0, 0.3];
const SIMPLE_FILL = 0.08, SIMPLE_LINE = 0.55;
const D2R = Math.PI / 180;

/**
 * panelGrid(w, d, panels) -> [{ u, v, long }]: the panels' centres in a w x d rectangle's own
 * frame (u along w, v along d, from its centre), in the orientation that holds more (landscape,
 * the long side along w, on a tie), rows filled from -v and each row centred; long is the size
 * along u.
 */
export function panelGrid(w, d, panels) {
  const n = (size, side) => Math.floor((size + PANEL_GAP) / (side + PANEL_GAP) + 1e-9);
  const land = n(w, PANEL[0]) * n(d, PANEL[1]), port = n(w, PANEL[1]) * n(d, PANEL[0]);
  const [pu, pv] = land >= port ? PANEL : [PANEL[1], PANEL[0]];
  const cols = n(w, pu), rows = Math.min(n(d, pv), Math.ceil(panels / Math.max(1, cols)));
  const out = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, panels - r * cols);
    for (let c = 0; c < inRow; c++) {
      out.push({ u: (c - (inRow - 1) / 2) * (pu + PANEL_GAP), v: (r - (rows - 1) / 2) * (pv + PANEL_GAP), long: pu, short: pv });
    }
  }
  return out;
}

// the octagon of a w x d tub: the corners cut by k, as for the narrower side
function octagon(w, d) {
  const s = Math.min(w, d), k = (s - s / (1 + Math.SQRT2)) / 2, x = w / 2, z = d / 2;
  return [[-x + k, -z], [x - k, -z], [x, -z + k], [x, z - k], [x - k, z], [-x + k, z], [-x, z - k], [-x, -z + k]];
}

// where a point [dx, dz] of an item's frame lands on the plan: the engine turns the item by -rot
export function turned(it, dx, dz) {
  const a = (it.rot || 0) * D2R, c = Math.cos(a), s = Math.sin(a);
  return [it.pos[0] + dx * c - dz * s, it.pos[1] + dx * s + dz * c];
}

export default function build({ THREE, kit, C, model, look, state, roof, layer, storeys, bands }) {
  const items = ((model.future || {}).items || []).filter(it => it && Array.isArray(it.pos));
  if (!items.length) return null;
  const lit = look.lit;
  const group = new THREE.Group(), lift = new THREE.Group();
  // with a basement the ground storey's contents are lift band 0's
  const B = bands(group, lift);

  // a lit style's one material per surface (the lifted panels' ones transparent at opacity 1, so
  // they fade with the roof); the simple style's one fill and its line
  const mats = {};
  const fill = lit ? null : kit.basic({ color: C.lineSoft, opacity: SIMPLE_FILL, side: THREE.DoubleSide });
  function mat(name, lifted) {
    if (fill) return fill;
    const key = lifted ? name + '~' : name;
    return mats[key] || (mats[key] = look.material(name, lifted ? { transparent: true, opacity: 1 } : {}));
  }
  const line = lit ? null : kit.lineMat({ color: C.lineSoft, opacity: SIMPLE_LINE });
  // a mesh of the item, tagged for taps; a geometry or a prepared mesh (an InstancedMesh). The lit
  // styles cast and take shadows, glass casts none; the simple style outlines the mesh
  const targets = [];
  function add(parent, geoOrMesh, name, id, inLift) {
    const m = geoOrMesh.isMesh ? geoOrMesh : new THREE.Mesh(geoOrMesh, mat(name, inLift));
    m.userData = { ...m.userData, feature: id, lifted: !!inLift };
    if (line) { m.renderOrder = 5; if (m.geometry && !m.isInstancedMesh) m.add(kit.edges(m.geometry, line, 20)); }
    else { m.castShadow = name !== 'glass'; m.receiveShadow = true; }
    parent.add(m);
    targets.push(m);
    return m;
  }
  const box = (w, h, d) => kit.keep(new THREE.BoxGeometry(w, h, d));
  // a level outline [[x, z], ...] with holes, from y0 up to y1
  function slab(pts, holes, y0, y1) {
    const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    holes.forEach(h => sh.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, z)))));
    const geo = kit.keep(new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false }));
    geo.rotateX(Math.PI / 2);
    geo.translate(0, y1, 0);
    return geo;
  }
  const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

  // a house room's floor covers what stands in it: such an item takes taps with the roof off only
  const indoor = new Set();
  // an item stands on the ground, so the house is the ground storey's rooms (building's inRoom)
  const building = layer('building'), inHouse = ([x, z]) => !!(building && building.api && building.api.inRoom(x, z));

  // the festoons' posts on the plan: a screen post within JOINT of one is that post, drawn once
  const fposts = items.filter(it => it.kind === 'festoon').flatMap(it => (it.posts || []).map(([dx, dz, h]) => ({ it, dx, dz, h, at: turned(it, dx, dz), used: false })));

  // snow blankets over the PV panels, toggled with the winter layer
  const pvSnow = lit ? new THREE.Group() : null;
  if (pvSnow) {
    pvSnow.userData.part = 'pv-snow';
    pvSnow.visible = false;
    lift.add(pvSnow);
  }
  const pvSnowMat = lit ? kit.surface('snow', { transparent: true, opacity: 1 }) : null;

  function pv(it) {
    const top = roof.top(it.roof);
    // the card's model is not validated: an item off a hip or gable roof's faces is left out
    // rather than tilted by a slope it does not lie on
    const plane = roof.planeAt(it.roof, ...it.pos);
    if (!plane && roof.faces(it.roof)) return;
    const [gx, gz] = plane ?? [top(1, 0) - top(0, 0), top(0, 1) - top(0, 0)];
    const tx = Math.atan(gx), tz = Math.atan(gz);
    const [w, d] = it.size, turnedItem = it.rot === 90 || it.rot === 270;
    // on a face the grid is laid out on the slope's true length and drawn back onto the plan, so
    // the panels lie edge to edge (scripts/house3d_model.py's pv_size); a shed roof's as planned
    const sx = plane ? Math.cos(tx) : 1, sz = plane ? Math.cos(tz) : 1;
    const [su, sv] = turnedItem ? [sz, sx] : [sx, sz];
    const geoL = box(PANEL[0], PANEL_T, PANEL[1]), geoP = box(PANEL[1], PANEL_T, PANEL[0]);
    // the steel frame is a slightly wider, thinner box under the glass, so a rim of it shows
    const rimL = box(PANEL[0] + PANEL_RIM, PANEL_T - 0.012, PANEL[1] + PANEL_RIM), rimP = box(PANEL[1] + PANEL_RIM, PANEL_T - 0.012, PANEL[0] + PANEL_RIM);
    const snowL = lit ? box(PANEL[0] - PANEL_SNOW.inset, PANEL_SNOW.t, PANEL[1] - PANEL_SNOW.inset) : null;
    const snowP = lit ? box(PANEL[1] - PANEL_SNOW.inset, PANEL_SNOW.t, PANEL[0] - PANEL_SNOW.inset) : null;
    const n = [-Math.sin(tx), Math.cos(tx) * Math.cos(tz), -Math.sin(tz)];
    panelGrid(w / su, d / sv, it.panels).forEach(p => {
      // the grid's frame turned by rot onto the plan, the long side along u
      const a = -(it.rot || 0) * D2R, ca = Math.cos(a), sa = Math.sin(a), u = p.u * su, v = p.v * sv;
      const x = it.pos[0] + u * ca + v * sa, z = it.pos[1] - u * sa + v * ca;
      const alongX = (p.long === PANEL[0]) !== turnedItem;
      const m = add(lift, alongX ? geoL : geoP, 'blackGlass', it.id, true);
      m.userData.panel = true;
      add(m, alongX ? rimL : rimP, 'steel', it.id, true).position.y = -0.004;
      const px = x + n[0] * (PANEL_T / 2), py = top(x, z) + PANEL_LIFT + n[1] * (PANEL_T / 2), pz = z + n[2] * (PANEL_T / 2);
      m.position.set(px, py, pz);
      m.rotation.set(-tz, 0, tx);
      if (pvSnow) {
        const liftS = PANEL_T / 2 + PANEL_SNOW.t / 2 - 0.002;
        const sm = new THREE.Mesh(alongX ? snowL : snowP, pvSnowMat);
        sm.position.set(px + n[0] * liftS, py + n[1] * liftS, pz + n[2] * liftS);
        sm.rotation.set(-tz, 0, tx);
        sm.castShadow = false;
        sm.receiveShadow = true;
        sm.userData = { part: 'pv-snow', lifted: true };
        pvSnow.add(sm);
      }
    });
  }

  function charger(g, it) {
    add(g, box(0.08, CHARGER.post, 0.08), 'steel', it.id).position.set(0, CHARGER.post / 2, 0);
    const unit = add(g, box(CHARGER.w, CHARGER.h, CHARGER.d), 'anthracite', it.id);
    unit.position.set(0, CHARGER.post - CHARGER.h / 2 + 0.1, -(0.04 + CHARGER.d / 2));
    // the cable coiled on the front
    const coil = add(g, kit.keep(new THREE.TorusGeometry(0.11, 0.015, 6, 20)), 'steel', it.id);
    coil.position.set(0, CHARGER.post - CHARGER.h + 0.05, -(0.04 + CHARGER.d + 0.02));
  }

  function battery(g, it) {
    const [w, h, d] = BATTERY;
    add(g, box(w, h, d), 'cabinet', it.id).position.set(0, h / 2, 0);
  }

  // a gable profile across x, extruded along z: the glass hull; the frame posts, eaves, ridge and
  // rafters, on a timber sill
  function greenhouse(g, it) {
    const [w, d] = it.size || SIZE.greenhouse;
    const prof = [[-w / 2, 0], [w / 2, 0], [w / 2, EAVES], [0, RIDGE], [-w / 2, EAVES]];
    const hull = kit.keep(new THREE.ExtrudeGeometry(new THREE.Shape(prof.map(([x, y]) => new THREE.Vector2(x, y))), { depth: d, bevelEnabled: false }));
    hull.translate(0, 0, -d / 2);
    add(g, hull, 'glass', it.id);
    if (!lit) return;
    for (const x of [-w / 2, w / 2]) add(g, box(SILL[1], SILL[0], d + SILL[1]), 'timber', it.id).position.set(x, SILL[0] / 2, 0);
    for (const z of [-d / 2, d / 2]) add(g, box(w, SILL[0], SILL[1]), 'timber', it.id).position.set(0, SILL[0] / 2, z);
    for (const z of [-d / 2, 0, d / 2]) for (const x of [-w / 2, w / 2]) add(g, box(BAR, EAVES, BAR), 'frame', it.id).position.set(x, EAVES / 2, z);
    for (const x of [-w / 2, w / 2]) add(g, box(BAR, BAR, d), 'frame', it.id).position.set(x, EAVES, 0);
    add(g, box(BAR, BAR, d), 'frame', it.id).position.set(0, RIDGE, 0);
    const len = Math.hypot(w / 2, RIDGE - EAVES), slope = Math.atan2(RIDGE - EAVES, w / 2);
    for (const z of [-d / 2, d / 2]) for (const s of [-1, 1]) {
      const r = add(g, box(len, BAR, BAR), 'frame', it.id);
      r.position.set((s * w) / 4, (EAVES + RIDGE) / 2, z);
      r.rotation.z = -s * slope;
    }
  }

  // the round tub of staves and hoops, with its internal chimney and a step
  function roundTub(g, it) {
    const r = (it.size || SIZE.tub)[0] / 2, foot = r * TUB.flare, at = y => foot + ((r - foot) * y) / TUB.h;
    // the staves as one turned wall with a rim; 16 sides, so the simple style's outline draws them
    const wall = [[foot, 0], [r, TUB.h], [r - TUB.wall, TUB.h], [foot - TUB.wall, TUB.floor]].map(([x, y]) => new THREE.Vector2(x, y));
    add(g, kit.keep(new THREE.LatheGeometry(wall, 16)), 'timber', it.id);
    TUB.hoops.forEach(y => {
      const hoop = add(g, kit.keep(new THREE.TorusGeometry(at(y) + 0.01, 0.014, 4, 32)), 'steel', it.id);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = y;
    });
    const water = add(g, kit.keep(new THREE.CircleGeometry(at(TUB.water) - TUB.wall, 32)), 'water', it.id);
    water.rotation.x = -Math.PI / 2;
    water.position.y = TUB.water;
    // the stove sits inside at the back, its pipe standing above the rim
    const back = r - TUB.wall - TUB.pipe - 0.12;
    add(g, kit.keep(new THREE.CylinderGeometry(TUB.pipe, TUB.pipe, TUB.chimney + TUB.h - TUB.water, 12)), 'steel', it.id)
      .position.set(0, (TUB.water + TUB.h + TUB.chimney) / 2, back);
    const [sw, sh, sd] = TUB.step;
    add(g, box(sw, sh, sd), 'timber', it.id).position.set(0, sh / 2, -(foot + sd / 2 + 0.03));
  }

  // one edge of a deck rect [x0, z0, x1, z1] (n is -z): the axis it runs along, its range along it,
  // the fixed coordinate of the edge and the sign towards the deck's inside
  function edgeOf(e, [x0, z0, x1, z1]) {
    return {
      n: { axis: 'x', lo: x0, hi: x1, at: z0, inward: 1 }, s: { axis: 'x', lo: x0, hi: x1, at: z1, inward: -1 },
      w: { axis: 'z', lo: z0, hi: z1, at: x0, inward: 1 }, e: { axis: 'z', lo: z0, hi: z1, at: x1, inward: -1 }
    }[e];
  }
  const OPPOSITE = { n: 's', s: 'n', e: 'w', w: 'e' };

  // vertical outer cladding around a polygon ring [[x, z], ...] from y0 to y1, with metre UVs
  // running along the perimeter (u) and height (v) so vertical staves wrap cleanly round every face
  function ringWall(pts, y0, y1) {
    const pos = [], uv = [], idx = [];
    let perim = 0;
    pts.forEach(([ax, az], i) => {
      const [bx, bz] = pts[(i + 1) % pts.length], len = Math.hypot(bx - ax, bz - az), k = pos.length / 3;
      pos.push(ax, y0, az, ax, y1, az, bx, y1, bz, bx, y0, bz);
      uv.push(perim, y0, perim, y1, perim + len, y1, perim + len, y0);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      perim += len;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return kit.keep(geo);
  }

  function octagonTub(g, it) {
    const [w, d] = it.size || SIZE.tub, id = it.id, deck = it.deck;
    const [ox, oz] = deck && Array.isArray(deck.offset) ? deck.offset : [0, 0], rimY = OCT.rim, y0 = deck ? OCT.bottom : 0;
    const outer = octagon(w, d), inner = octagon(w - 2 * OCT.wall, d - 2 * OCT.wall);
    if (lit) {
      // outer dark stained wood vertical staves + vertical corner trims
      const woodShell = add(g, ringWall(outer, y0, rimY), 'tubWood', id);
      woodShell.material.side = THREE.DoubleSide;
      const trimY0 = deck ? DECK.top : 0, trimH = rimY - trimY0;
      outer.forEach(([cx, cz]) => {
        const c = add(g, box(0.032, trimH, 0.032), 'handle', id);
        c.position.set(cx, trimY0 + trimH / 2, cz);
      });
      // dark glossy fibreglass interior shell, submerged octagonal bench and floor
      const mid = octagon(w - OCT.wall, d - OCT.wall);
      add(g, slab(mid, [inner], y0, rimY), 'tubLiner', id);
      const seatInner = octagon(Math.max(0.4, w - 2 * (OCT.wall + OCT.bench)), Math.max(0.4, d - 2 * (OCT.wall + OCT.bench)));
      const benchY = rimY - OCT.benchDrop, floorY = rimY - OCT.floorDrop;
      add(g, slab(inner, [seatInner], floorY, benchY), 'tubLiner', id);
      add(g, slab(inner, [], floorY - 0.04, floorY), 'tubLiner', id);
      // wide sculpted glossy dark fibreglass rim lip
      add(g, slab(octagon(w + 2 * OCT.lip[0], d + 2 * OCT.lip[0]), [inner], rimY, rimY + OCT.lip[1]), 'tubLiner', id);
      // rippled semi-transparent water so the dark interior bench softly reads underneath
      const waterGeo = kit.keep(kit.flatShape(inner));
      const wp = waterGeo.attributes.position, wuv = waterGeo.attributes.uv;
      for (let i = 0; i < wuv.count; i++) wuv.setXY(i, wp.getX(i), wp.getZ(i));
      const waterMat = look.material('water', {
        color: new THREE.Color('#1d4b58'),
        roughness: 0.07,
        metalness: 0.12,
        transparent: true,
        opacity: 0.72,
        normalMap: kit.waterNormal(),
        normalScale: new THREE.Vector2(0.22, 0.22)
      });
      const water = add(g, new THREE.Mesh(waterGeo, waterMat), 'water', id);
      water.position.y = rimY - OCT.water;
      water.castShadow = false;
    } else {
      add(g, slab(outer, [inner], y0, rimY), 'anthracite', id);
      add(g, slab(octagon(w + 2 * OCT.lip[0], d + 2 * OCT.lip[0]), [inner], rimY, rimY + OCT.lip[1]), 'handle', id);
      const water = add(g, kit.keep(kit.flatShape(inner)), 'water', id);
      water.position.y = rimY - OCT.water;
    }
    if (lit) blueTub(g, w, d, rimY);
    if (!deck) return;
    const num2 = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
    if (!num2(deck.size) || !num2(deck.offset)) return; // the card's model is not validated
    const [dw, dd] = deck.size, rectD = [ox - dw / 2, oz - dd / 2, ox + dw / 2, oz + dd / 2];
    // shift deck & walk UVs by item world pos when unrotated so board seams align seamlessly with house decks
    const worldUv = geo => {
      if ((it.rot || 0) === 0 && geo.attributes.uv) {
        const uv = geo.attributes.uv, [px, pz] = it.pos;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) + px, uv.getY(k) + pz);
      }
      return geo;
    };
    add(g, worldUv(slab(rect(...rectD), [outer], 0, DECK.top)), 'deck', id).userData.part = 'deck';
    // each walk a slab at the house deck's height (extruded for metre-scale deck board UVs), a step
    // up to the deck where one meets it; the later of two overlapping walks stands a hair higher
    (it.walks || []).forEach(([x0, z0, x1, z1], i) => {
      const top = DECK.walk + i * DECK.nudge;
      const walk = add(g, worldUv(slab(rect(x0, z0, x1, z1), [], 0, top)), 'deck', id);
      walk.userData.part = 'walk';
      const [dx0, dz0, dx1, dz1] = rectD, near = (a, b) => Math.abs(a - b) < 0.01;
      const lapX = Math.min(x1, dx1) - Math.max(x0, dx0), lapZ = Math.min(z1, dz1) - Math.max(z0, dz0), sh = (DECK.top + DECK.walk) / 2;
      const step = (cx, cz, sx, sz) => add(g, worldUv(slab(rect(cx - sx / 2, cz - sz / 2, cx + sx / 2, cz + sz / 2), [], 0, sh)), 'deck', id);
      if (lapZ > 0 && near(x1, dx0)) step(x1 - DECK.step / 2, (Math.max(z0, dz0) + Math.min(z1, dz1)) / 2, DECK.step, lapZ);
      if (lapZ > 0 && near(x0, dx1)) step(x0 + DECK.step / 2, (Math.max(z0, dz0) + Math.min(z1, dz1)) / 2, DECK.step, lapZ);
      if (lapX > 0 && near(z1, dz0)) step((Math.max(x0, dx0) + Math.min(x1, dx1)) / 2, z1 - DECK.step / 2, lapX, DECK.step);
      if (lapX > 0 && near(z0, dz1)) step((Math.max(x0, dx0) + Math.min(x1, dx1)) / 2, z0 + DECK.step / 2, lapX, DECK.step);
    });
    // a point of an edge's frame: along it, and out from the deck's edge (negative is inside)
    const put = (E, along, out) => (E.axis === 'x' ? [along, E.at - E.inward * out] : [E.at - E.inward * out, along]);
    const stoveEdge = it.stove ? edgeOf(it.stove, rectD) : null, stoveAt = 0; // centred on the tub
    const bar = (E, along, out, len, h, thick, y, name) => {
      const sx = E.axis === 'x' ? len : thick, sz = E.axis === 'x' ? thick : len, [x, z] = put(E, along, out);
      return add(g, box(sx, h, sz), name, id).position.set(x, y, z);
    };
    const posts = new Set();
    (it.screens || []).forEach(e => {
      const E = edgeOf(e, rectD), lo = E.lo + SCREEN.inset, hi = E.hi - SCREEN.inset, top = DECK.top + SCREEN.h, line0 = -SCREEN.inset;
      if (!lit) {
        const [x, z] = put(E, (lo + hi) / 2, line0), len = hi - lo;
        add(g, box(E.axis === 'x' ? len : SCREEN.board[0], SCREEN.h, E.axis === 'x' ? SCREEN.board[0] : len), 'anthracite', id).position.set(x, DECK.top + SCREEN.h / 2, z);
        return;
      }
      // posts at the ends and every 1.2 m; one under a festoon post is that post, as tall as it
      const along = [];
      for (let a = lo; a < hi - 0.3; a += SCREEN.every) along.push(a);
      along.push(hi);
      along.forEach(a => {
        const [x, z] = put(E, a, line0), key = `${x.toFixed(2)},${z.toFixed(2)}`, at = turned(it, x, z), shared = fposts.find(p => Math.hypot(p.at[0] - at[0], p.at[1] - at[1]) <= SCREEN.joint);
        if (shared) shared.used = true;
        const h = shared ? Math.max(shared.h, top) : top;
        // two screens meeting at a corner share the post there
        if (posts.has(key)) return;
        posts.add(key);
        const post = add(g, box(SCREEN.post, h, SCREEN.post), 'anthracite', id);
        post.position.set(x, h / 2, z);
        post.userData.part = 'post';
      });
      const hasPanel = stoveEdge && e === it.stove;
      const gap = hasPanel ? [stoveAt - SCREEN.panel / 2, stoveAt + SCREEN.panel / 2] : null;
      bar(E, (lo + hi) / 2, line0, hi - lo + SCREEN.post, SCREEN.rail[1], SCREEN.rail[0], top - SCREEN.rail[1] / 2, 'anthracite');
      if (hasPanel) bar(E, stoveAt, line0, SCREEN.panel, SCREEN.h - SCREEN.rail[1], 0.02, DECK.top + (SCREEN.h - SCREEN.rail[1]) / 2, 'anthracite');
      // the boards, 45 degrees about the vertical, in one InstancedMesh per run
      const bh = SCREEN.h - SCREEN.rail[1], at = [];
      for (let a = lo; a <= hi + 1e-9; a += SCREEN.pitch) if (!gap || a < gap[0] || a > gap[1]) at.push(a);
      const boards = new THREE.InstancedMesh(box(SCREEN.board[0], bh, SCREEN.board[1]), mat('anthracite'), at.length), dummy = new THREE.Object3D();
      at.forEach((a, i) => {
        const [x, z] = put(E, a, line0);
        dummy.position.set(x, DECK.top + bh / 2, z);
        dummy.rotation.set(0, Math.PI / 4, 0);
        dummy.updateMatrix();
        boards.setMatrixAt(i, dummy.matrix);
      });
      boards.instanceMatrix.needsUpdate = true;
      boards.userData.part = 'boards';
      add(g, boards, 'anthracite', id);
    });
    if (stoveEdge) {
      const E = stoveEdge, [sw, sd, sh] = STOVE.size, near = STOVE.out, mid = near + sd / 2;
      const padTop = STOVE.pad[2], [pw, pd] = STOVE.pad;
      const at = (along, out) => put(E, along, out); // out from the edge, away from the deck
      const flat = (len, depth, h, along, out, y, name) => {
        const [x, z] = at(along, out);
        return add(g, box(E.axis === 'x' ? len : depth, h, E.axis === 'x' ? depth : len), name, id).position.set(x, y, z);
      };
      flat(pw, pd, padTop, stoveAt, near - 0.05 + pd / 2, padTop / 2, 'paving');
      flat(sw, sd, sh, stoveAt, mid, padTop + sh / 2, 'anthracite');
      g.children[g.children.length - 1].userData.part = 'stove';
      const [fx, fz] = at(stoveAt, near + STOVE.flue), top = STOVE.top, capY = top - STOVE.cap;
      const pipe = add(g, kit.keep(new THREE.CylinderGeometry(STOVE.pipe, STOVE.pipe, capY - padTop - sh, 14)), 'steel', id);
      pipe.position.set(fx, (capY + padTop + sh) / 2, fz);
      pipe.userData.part = 'chimney';
      const cap = add(g, kit.keep(new THREE.ConeGeometry(STOVE.pipe * 1.8, STOVE.cap, 14)), 'steel', id);
      cap.position.set(fx, capY + STOVE.cap / 2, fz);
      // two pipes from the stove's near face through the screen to the tub
      const tubEdge = { n: -d / 2, s: d / 2, w: -w / 2, e: w / 2 }[it.stove], length = Math.abs(tubEdge - E.at) + near;
      STOVE.pipes.forEach(([off, y]) => {
        const [px, pz] = at(stoveAt + off, near - length / 2);
        const cyl = add(g, kit.keep(new THREE.CylinderGeometry(STOVE.pipeR, STOVE.pipeR, length, 8)), 'steel', id);
        cyl.position.set(px, y, pz);
        cyl.rotation.set(E.axis === 'x' ? Math.PI / 2 : 0, 0, E.axis === 'x' ? 0 : Math.PI / 2);
      });
      // a bench on the deck against the opposite edge, at its low end
      const F = edgeOf(OPPOSITE[it.stove], rectD), [bl, bd, bh2, off] = BENCH, a0 = F.lo + off + bl / 2;
      const [bx, bz] = put(F, a0, -bd / 2);
      add(g, box(F.axis === 'x' ? bl : bd, bh2, F.axis === 'x' ? bd : bl), 'deck', id).position.set(bx, DECK.top + bh2 / 2, bz);
    }
  }

  // the octagon tub's blue night: an additive glow over the water, a liner of the same blue on the
  // inner walls (a vertical gradient from the water up, a DataTexture so the tests need no DOM), and
  // a real light over the rim, whose intensity alone follows the night
  function blueTub(g, w, d, rimY) {
    const inner = octagon(w - 2 * OCT.wall, d - 2 * OCT.wall), y0 = rimY - OCT.water;
    const xs = inner.map(p => p[0]), zs = inner.map(p => p[1]);
    const x0 = Math.min(...xs), z0 = Math.min(...zs), sx = Math.max(...xs) - x0, sz = Math.max(...zs) - z0;
    const geo = kit.keep(kit.flatShape(inner)), pa = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pa.getX(i) - x0) / sx, (pa.getZ(i) - z0) / sz);
    const plane = tag(g, new THREE.Mesh(geo, blueWater), 'glow');
    plane.position.y = y0 + BLUE.plane;
    plane.renderOrder = 2;
    // the liner: one quad per inner wall, v 0 at the water to 1 at LINER.top under the rim
    const ring = octagon(w - 2 * (OCT.wall + LINER.in), d - 2 * (OCT.wall + LINER.in)), y1 = rimY - LINER.top, pos = [], tex = [], idx = [];
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length], k = pos.length / 3;
      pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
      tex.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    });
    const liner = new THREE.BufferGeometry();
    liner.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    liner.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
    liner.setIndex(idx);
    kit.keep(liner);
    tag(g, new THREE.Mesh(liner, blueLiner), 'glow').renderOrder = 2;
    const light = look.realLight(new THREE.PointLight(BLUE.light, 0, BLUE.reach));
    if (light) {
      light.position.set(0, rimY + BLUE.over, 0);
      g.add(light);
      reals.push([light, BLUE.power]);
    }
  }

  // a firewood store (front to -z, its back edge against what it leans on): a sill on bearers, posts
  // at the front corners and middle and the back corners, a lean-to roof overhanging the front and
  // the ends, and the logs as two InstancedMeshes (bark sides, end grain facing the front); in the
  // lit styles a small warm LED under the roof's front edge with its halo and pool
  function woodstore(g, it) {
    // a size under the posts' and the logs' margins would break the shape: drawn at least this big
    const [w, d] = (it.size || SIZE.woodstore).map((v, i) => Math.max(v, [0.4, 0.3][i])), id = it.id, z0 = -d / 2, z1 = d / 2;
    const fz = z0 + STORE.inset, bz = z1 - STORE.inset, slope = (STORE.back - STORE.front) / (bz - fz), ang = Math.atan(slope);
    const zA = z0 - STORE.over[0], cz = (zA + z1) / 2, len = (z1 - zA) / Math.cos(ang), height = z => STORE.front + (z - fz) * slope;
    const roof = add(g, box(w + 2 * STORE.over[1], STORE.roofT, len), 'anthracite', id);
    roof.position.set(0, height(cz) + STORE.roofT / (2 * Math.cos(ang)), cz);
    roof.rotation.x = -ang;
    if (!lit) {
      add(g, box(w, STORE.front - 0.1, d), 'timber', id).position.set(0, (STORE.front - 0.1) / 2, 0);
      return;
    }
    const post = (x, z, h) => { const p = add(g, box(STORE.post, h, STORE.post), 'timber', id); p.position.set(x, h / 2, z); p.userData.part = 'post'; };
    const px = w / 2 - STORE.post / 2;
    [-px, 0, px].forEach(x => post(x, fz, STORE.front));
    [-px, px].forEach(x => post(x, bz, STORE.back));
    const slab = add(g, box(w, STORE.sillT, d), 'timber', id);
    slab.position.set(0, STORE.sill - STORE.sillT / 2, 0);
    slab.userData.part = 'sill';
    [-w / 2 + 0.1, 0, w / 2 - 0.1].forEach(x => add(g, box(0.08, STORE.sill - STORE.sillT, d - 0.1), 'timber', id).position.set(x, (STORE.sill - STORE.sillT) / 2, 0));
    // the logs: rows of them lengthwise, every other row half a log along, lengths and radii jittered
    const rand = kit.seeded(`woodstore-${id}`), xLo = -px + STORE.post / 2, xHi = px - STORE.post / 2, step = LOGS.r * 2, rows = [];
    for (let k = 0, y = STORE.sill + LOGS.r; y + LOGS.r <= LOGS.top; k++, y += step * 0.9) {
      for (let x = xLo + LOGS.r + (k % 2) * LOGS.r; x + LOGS.r <= xHi + 1e-9; x += step) rows.push([x, y]);
    }
    const base = d - 0.14, sides = new THREE.InstancedMesh(kit.keep(new THREE.CylinderGeometry(1, 1, 1, 10).rotateX(Math.PI / 2)), kit.surface('timber', { color: new THREE.Color('#66584a'), roughness: 0.95 }), rows.length);
    const ends = new THREE.InstancedMesh(kit.keep(new THREE.CircleGeometry(1, 10).rotateY(Math.PI)), kit.surface('timber', { color: new THREE.Color('#c9a878'), roughness: 0.9 }), rows.length);
    const dummy = new THREE.Object3D(), col = new THREE.Color();
    rows.forEach(([x, y], i) => {
      const r = LOGS.r * (0.85 + 0.3 * rand()), l = base * (0.85 + 0.15 * rand()), front = z0 + 0.06 + 0.04 * rand();
      dummy.position.set(x + (rand() - 0.5) * 0.006, y, front + l / 2);
      dummy.scale.set(r, r, l);
      dummy.updateMatrix();
      sides.setMatrixAt(i, dummy.matrix);
      sides.setColorAt(i, col.setScalar(0.8 + 0.35 * rand()));
      dummy.position.z = front - 0.002;
      dummy.scale.set(r, r, 1);
      dummy.updateMatrix();
      ends.setMatrixAt(i, dummy.matrix);
      ends.setColorAt(i, col.setScalar(0.85 + 0.3 * rand()));
    });
    sides.instanceMatrix.needsUpdate = ends.instanceMatrix.needsUpdate = true;
    sides.userData.part = 'logs';
    ends.userData.part = 'logs';
    add(g, sides, 'timber', id);
    add(g, ends, 'timber', id);
    const ly = height(zA) - 0.03, led = tag(g, new THREE.Mesh(box(w - 0.3, LOGS.led[0] * 0.4, LOGS.led[1]), fixture), 'fixture');
    led.position.set(0, ly, zA + 0.06);
    led.userData.feature = id;
    const sp = tag(g, new THREE.Sprite(halo), 'halo');
    sp.position.set(0, ly - 0.05, zA + 0.06);
    sp.scale.set(HALO, HALO, 1);
    const p = tag(g, new THREE.Mesh(kit.keep(new THREE.PlaneGeometry(w + 0.4, 1.2)), pool), 'pool');
    p.rotation.x = -Math.PI / 2;
    p.position.set(0, LED.poolY, zA - 0.35);
    p.renderOrder = 2;
  }

  function tub(g, it) {
    if (it.shape === 'octagon') octagonTub(g, it);
    else roundTub(g, it);
  }

  // the festoon's lights: bulbs and LED strips share one warm emissive surface, halos and pools
  // are additive; all follow the night, as the lights layer's luminaires do
  let fixture, halo, pool, blueWater, blueLiner, glow = 0;
  const glows = [], reals = [];
  if (lit) {
    fixture = kit.surface('frame', { emissive: new THREE.Color(WARM), emissiveIntensity: 0 });
    halo = kit.keep(new THREE.SpriteMaterial({
      map: kit.canvasTexture(64, [[0, 'rgba(255,226,170,1)'], [0.3, 'rgba(255,205,130,0.45)'], [1, 'rgba(255,185,95,0)']]),
      transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    pool = kit.basic({
      map: kit.canvasTexture(128, [[0, 'rgba(255,205,135,1)'], [0.45, 'rgba(255,190,110,0.4)'], [1, 'rgba(255,180,90,0)']]),
      opacity: 0, blending: THREE.AdditiveBlending
    });
    blueWater = kit.basic({
      map: kit.canvasTexture(128, [[0, 'rgba(70,180,255,0.9)'], [0.5, 'rgba(35,140,255,0.85)'], [1, 'rgba(10,70,220,0.6)']]),
      opacity: 0, blending: THREE.AdditiveBlending
    });
    // the liner's vertical gradient, water at the bottom row: rgba(90,190,255,1) to rgba(30,110,255,0.15)
    const rowsN = 16, px = new Uint8Array(rowsN * 4);
    for (let i = 0; i < rowsN; i++) {
      const t = i / (rowsN - 1);
      px.set([90 + (30 - 90) * t, 190 + (110 - 190) * t, 255, 255 * (1 + (0.15 - 1) * t)].map(Math.round), i * 4);
    }
    const ramp = kit.keep(new THREE.DataTexture(px, 1, rowsN, THREE.RGBAFormat));
    ramp.magFilter = ramp.minFilter = THREE.LinearFilter;
    ramp.colorSpace = THREE.SRGBColorSpace;
    ramp.needsUpdate = true;
    blueLiner = kit.basic({ map: ramp, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  }
  // a glow part: no shadows, hidden by day with the rest
  const tag = (parent, o, part) => { o.userData.part = part; o.castShadow = o.receiveShadow = false; parent.add(o); glows.push(o); return o; };

  // a tub's LED strip under both long edges of each walk in walk_leds, a narrow pool beside it
  function strips(g, it) {
    if (!lit || !it.walks) return;
    const poolGeo = kit.keep(new THREE.PlaneGeometry(1, 1));
    (it.walk_leds || []).filter(i => it.walks[i]).forEach(i => {
      const [x0, z0, x1, z1] = it.walks[i], alongX = x1 - x0 >= z1 - z0, len = alongX ? x1 - x0 : z1 - z0;
      [-1, 1].forEach(side => {
        // on the slab's face, just outside its long edge
        const edge = alongX ? (side < 0 ? z0 : z1) : (side < 0 ? x0 : x1), inset = edge + side * (LED.w / 2 + 0.002);
        const mid = alongX ? (x0 + x1) / 2 : (z0 + z1) / 2;
        const led = tag(g, new THREE.Mesh(box(alongX ? len : LED.w, LED.h, alongX ? LED.w : len), fixture), 'fixture');
        led.position.set(alongX ? mid : inset, DECK.walk - 0.025, alongX ? inset : mid);
        led.userData.feature = it.id;
        const p = tag(g, new THREE.Mesh(poolGeo, pool), 'pool');
        p.rotation.x = -Math.PI / 2;
        p.scale.set(alongX ? len + 0.6 : LED.pool, alongX ? LED.pool : len + 0.6, 1);
        p.position.set(alongX ? mid : edge + side * LED.pool / 2.2, LED.poolY, alongX ? edge + side * LED.pool / 2.2 : mid);
        p.renderOrder = 2;
      });
    });
  }

  function festoon(g, it) {
    const path = it.path || [];
    if (path.length < 2) return;
    const P = path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const bulbs = [], curves = [];
    let length = 0;
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], b = P[i + 1], span = a.distanceTo(b), sag = FEST.sag * span + FEST.sag0;
      const c = a.clone().add(b).multiplyScalar(0.5);
      c.y -= 2 * sag; // a quadratic Bezier's middle is the control point's half way down
      const curve = new THREE.QuadraticBezierCurve3(a, c, b);
      curves.push(curve);
      length += span;
      add(g, kit.keep(new THREE.TubeGeometry(curve, 16, FEST.wire, 4)), 'handle', it.id).castShadow = false;
      const n = Math.max(1, Math.round(span / FEST.every));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) bulbs.push(curve.getPointAt(k / n));
    }
    if (lit) {
      const lens = curves.map(c => c.getLength()), total = lens.reduce((a, v) => a + v, 0), n = Math.min(FEST_LIGHT.most, Math.ceil(length / FEST_LIGHT.every));
      for (let j = 0; j < n; j++) {
        const light = look.realLight(new THREE.PointLight(FEST_LIGHT.color, 0, FEST_LIGHT.reach));
        if (!light) break;
        let t = ((j + 0.5) / n) * total, k = 0;
        while (k < curves.length - 1 && t > lens[k]) t -= lens[k++];
        light.position.copy(curves[k].getPointAt(Math.min(1, t / lens[k])));
        light.position.y -= FEST_LIGHT.under;
        g.add(light);
        reals.push([light, FEST_LIGHT.power]);
      }
    }
    // a path point within ARM of a post hangs from a short arm from the post's top
    (it.posts || []).forEach(([px, pz, h]) => {
      P.filter(p => Math.hypot(p.x - px, p.z - pz) <= FEST.arm).forEach(p => {
        const top = new THREE.Vector3(px, h, pz), len = top.distanceTo(p);
        if (len < 1e-3) return;
        const arm = add(g, box(FEST.bar, FEST.bar, len), 'handle', it.id);
        arm.position.copy(top).add(p).multiplyScalar(0.5);
        arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), p.clone().sub(top).normalize());
      });
    });
    fposts.filter(p => p.it === it && !p.used).forEach(p => {
      const post = add(g, box(FEST.post, p.h, FEST.post), 'anthracite', it.id);
      post.position.set(p.dx, p.h / 2, p.dz);
      post.userData.part = 'post';
    });
    if (!lit) return;
    const bulbM = new THREE.InstancedMesh(kit.keep(new THREE.SphereGeometry(FEST.bulb, 8, 6)), fixture, bulbs.length), d = new THREE.Object3D();
    bulbs.forEach((p, i) => {
      d.position.set(p.x, p.y - FEST.drop, p.z);
      d.updateMatrix();
      bulbM.setMatrixAt(i, d.matrix);
      const sp = tag(g, new THREE.Sprite(halo), 'halo');
      sp.position.set(p.x, p.y - FEST.drop, p.z);
      sp.scale.set(HALO, HALO, 1);
    });
    bulbM.instanceMatrix.needsUpdate = true;
    bulbM.userData = { part: 'bulbs', feature: it.id, lifted: false };
    bulbM.castShadow = bulbM.receiveShadow = false;
    g.add(bulbM);
    targets.push(bulbM);
    glows.push(bulbM);
    bulbM.userData.bulbs = bulbs.length;
  }

  const KINDS = { charger, battery, greenhouse, woodstore, tub, festoon };
  // the tubs first, so a festoon knows which of its posts a screen already stands on
  [...items.filter(it => it.kind !== 'festoon'), ...items.filter(it => it.kind === 'festoon')].forEach(it => {
    if (it.kind === 'pv') return pv(it);
    if (!KINDS[it.kind]) return;
    const g = new THREE.Group();
    g.position.set(it.pos[0], 0, it.pos[1]);
    // rot turns the item's front from the street side (-z) towards +x
    g.rotation.y = -(it.rot || 0) * D2R;
    KINDS[it.kind](g, it);
    if (it.kind === 'tub' && it.shape === 'octagon' && it.deck) strips(g, it);
    if (inHouse(it.pos)) indoor.add(it.id);
    // an item in the house stands with the ground storey's contents: with a basement, lift band 0
    (indoor.has(it.id) ? B.of(storeys.ground) : group).add(g);
  });
  glows.forEach(o => { o.visible = false; });
  if (pvSnow) {
    const wApi = layer('winter') && layer('winter').api;
    if (wApi && wApi.watch) wApi.watch(v => { pvSnow.visible = v; });
  }

  B.separate();
  return {
    id: 'future',
    group,
    lift,
    lifts: B.lifts,
    toggle: true,
    // the festoon's bulbs, the walks' LED strips and the tub's blue glow with the night, as the lights
    // layer's do; the real lights change only their intensity
    update: lit && (glows.length || reals.length) ? (dt, k) => {
      const goal = state.night || 0;
      let moving = false;
      if (kit.near(glow, goal)) glow = goal;
      else { glow += (goal - glow) * k; moving = true; }
      fixture.emissiveIntensity = glow * GLOW;
      halo.opacity = glow * HALO_OPACITY;
      pool.opacity = glow * POOL_OPACITY;
      blueWater.opacity = blueLiner.opacity = glow * BLUE.opacity;
      reals.forEach(([light, power]) => { light.intensity = glow * power; });
      glows.forEach(o => { o.visible = glow > 0; });
      return moving;
    } : undefined,
    // the raycaster ignores visibility: the panels take no tap while the roof is raised and
    // hidden, an item in a house room none while the roof is on
    hit(ray) {
      const open = state.mode === 'open';
      // a hidden bulb takes no tap
      const live = targets.filter(m => (m.userData.part === 'bulbs' && glow === 0 ? false : m.userData.lifted ? state.roofFade >= 0.5 : open || !indoor.has(m.userData.feature)));
      const hits = ray.intersectObjects(live, false);
      return hits.length ? { feature: hits[0].object.userData.feature, target: hits[0].object } : null;
    }
  };
}
