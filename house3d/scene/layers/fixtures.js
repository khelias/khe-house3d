// The indoor lamps (geometry.fixtures), a lit style's alone: each lamp's body on its storey (ctx.bands,
// so it lifts with that storey's contents), in its finish's surface, and what it lights as additive
// glows, never a real-time light. A wall washer (wall_updown) is a cylinder out from the wall with a
// glowing cap at each end and a wash on the wall face above and below it, planes on the wall rather
// than sprites so they stay on it seen from above; a wall spot (wall_spot) a plate, an arm and a
// head pointing down with a glowing disc and a halo under it; a pendant a woven rattan dome on a
// cord from its storey's cut, glowing, with a halo under it; a wash stops at the storey's cut and
// floor. A lamp's glow is the highest level of
// the markers whose fixture names it, 0 while none is on; with no such marker it is
// ctx.state.night, or 0 when the lamp's night is false; eased like a room's glow. The glows scale
// their material's colour, not its opacity, which a lifted band's fade owns. Nothing casts a shadow.
// The simple style has none (the layer builds null), and the studio stage does not build it.
// FINISH, BACK and SHADE_H / 2 are house3d_model.py's FIXTURE_FINISHES, FIXTURE_BACK and
// PENDANT_HALF, which engine-fixtures.test.mjs compares
export const FINISH = { black: 'anthracite', rattan: 'rattan', white: 'white' };
export const BACK = { wall_updown: 0.09, wall_spot: 0.13 }; // pos out from the wall
const UPDOWN_R = 0.04, UPDOWN_H = 0.16, CAP_R = 0.033, CAP_H = 0.004;
const WASH_W = 0.3, WASH_L = 0.7, WASH_OUT = 0.004; // each wash's width and length, its gap off the wall
const PLATE = [0.07, 0.12, 0.025], ARM_T = 0.015, HEAD_R = 0.045, HEAD_L = 0.1; // a wall spot
export const SHADE_H = 0.35;
const SHADE_W = 0.45, CORD_R = 0.004, WEAVE = '#6e5434'; // a pendant
const SPOT_HALO = 0.5, PENDANT_HALO = 1.2, HALO_DROP = 0.08;
const SEGMENTS = 20;
const WARM = '#ffcf8a', BODY_GLOW = 1.6, CAP_GLOW = 1, WASH_GLOW = 0.8, HALO_GLOW = 0.7;

export default function build({ THREE, kit, model, state, look, storeys: st, bands, storeyOf }) {
  // the card's model is not validated: a lamp this engine cannot draw is left out, not the layer
  const drawable = f => f && FINISH[f.finish] && Array.isArray(f.pos) && f.pos.length === 3
    && (f.kind === 'pendant' || (BACK[f.kind] && Array.isArray(f.face) && Math.hypot(f.face[0], f.face[1]) > 0));
  const list = Array.isArray(model.fixtures) ? model.fixtures.filter(drawable) : [];
  if (!look.lit || !list.length) return null;
  const group = new THREE.Group(), lift = new THREE.Group();
  const B = bands(group, lift);
  const warm = new THREE.Color(WARM);
  const bodyOf = {};
  const body = finish => bodyOf[finish] || (bodyOf[finish] = kit.surface(FINISH[finish]));
  const cord = kit.surface('anthracite');
  const additive = o => kit.basic({ color: 0x000000, blending: THREE.AdditiveBlending, ...o });
  const haloTex = kit.canvasTexture(64, [[0, 'rgba(255,226,170,1)'], [0.3, 'rgba(255,205,130,0.45)'], [1, 'rgba(255,185,95,0)']]);
  // the upper half of a radial glow: brightest at the plane's lamp end, fading away from it
  const washTex = kit.canvasTexture(64, [[0, 'rgba(255,214,150,1)'], [0.4, 'rgba(255,196,120,0.45)'], [1, 'rgba(255,180,95,0)']]);
  washTex.repeat.set(1, 0.5);
  washTex.offset.set(0, 0.5);
  // the shared geometries, a kind's built even when no lamp of it is drawn, so the kit frees them
  const cylinder = (r, h) => kit.keep(new THREE.CylinderGeometry(r, r, h, SEGMENTS));
  const updownGeo = cylinder(UPDOWN_R, UPDOWN_H), capGeo = cylinder(CAP_R, CAP_H), headGeo = cylinder(HEAD_R, HEAD_L), discGeo = cylinder(HEAD_R * 0.8, CAP_H);
  const armL = BACK.wall_spot - PLATE[2] - HEAD_R;
  const plateGeo = kit.keep(new THREE.BoxGeometry(...PLATE)), armGeo = kit.keep(new THREE.BoxGeometry(ARM_T, ARM_T, armL)), cordGeo = cylinder(CORD_R, 1);
  const washUp = kit.keep(new THREE.PlaneGeometry(WASH_W, WASH_L).translate(0, WASH_L / 2, 0)), washDown = kit.keep(washUp.clone().rotateZ(Math.PI));
  const domeGeo = kit.keep(new THREE.SphereGeometry(SHADE_W / 2, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2));
  const weaveGeo = kit.keep(new THREE.WireframeGeometry(domeGeo));
  const weave = kit.lineMat({ color: WEAVE, opacity: 0.7 });

  const lamps = list.map(f => {
    const storey = storeyOf(f), where = B.of(storey), [x, y, z] = f.pos, { floor, cut } = st.list[storey] || st.list[st.ground];
    const lamp = { f, glow: 0, mats: [], sprites: [], bodies: [], objects: [] };
    const tag = (o, part) => {
      o.userData.part = part;
      o.userData.fixture = f.id;
      o.castShadow = o.receiveShadow = false;
      where.add(o);
      if (part !== 'fixture' && part !== 'cord') lamp.objects.push(o);
      return o;
    };
    const halo = (size, at) => {
      const m = kit.keep(new THREE.SpriteMaterial({ map: haloTex, color: 0x000000, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      const s = tag(new THREE.Sprite(m), 'halo');
      s.position.set(...at);
      s.scale.set(size, size, 1);
      lamp.sprites.push(m);
    };
    if (BACK[f.kind]) {
      const n = Math.hypot(f.face[0], f.face[1]), dx = f.face[0] / n, dz = f.face[1] / n;
      const turn = Math.atan2(dx, dz), out = d => [x - dx * (BACK[f.kind] - d), z - dz * (BACK[f.kind] - d)];
      const glowMat = additive({});
      lamp.mats.push([glowMat, CAP_GLOW]);
      if (f.kind === 'wall_updown') {
        tag(new THREE.Mesh(updownGeo, body(f.finish)), 'fixture').position.set(x, y, z);
        [1, -1].forEach(s => tag(new THREE.Mesh(capGeo, glowMat), 'glow').position.set(x, y + s * (UPDOWN_H / 2 + CAP_H / 2), z));
        const washMat = additive({ map: washTex, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
        lamp.mats.push([washMat, WASH_GLOW]);
        const [wx, wz] = out(WASH_OUT);
        // each wash stops at the storey's cut and floor, where the wall it lies on is cut or ends
        const top = y + UPDOWN_H / 2, foot = y - UPDOWN_H / 2;
        [[washUp, top, cut - top], [washDown, foot, foot - floor]].forEach(([geo, at, room]) => {
          if (room <= 0) return;
          const p = tag(new THREE.Mesh(geo, washMat), 'wash');
          p.position.set(wx, at, wz);
          p.rotation.y = turn;
          p.scale.y = Math.min(1, room / WASH_L);
          p.renderOrder = 2;
        });
      } else {
        const [px, pz] = out(PLATE[2] / 2);
        const plate = tag(new THREE.Mesh(plateGeo, body(f.finish)), 'fixture');
        plate.position.set(px, y, pz);
        plate.rotation.y = turn;
        const [ax, az] = out(PLATE[2] + armL / 2);
        const arm = tag(new THREE.Mesh(armGeo, body(f.finish)), 'fixture');
        arm.position.set(ax, y, az);
        arm.rotation.y = turn;
        tag(new THREE.Mesh(headGeo, body(f.finish)), 'fixture').position.set(x, y, z);
        tag(new THREE.Mesh(discGeo, glowMat), 'glow').position.set(x, y - HEAD_L / 2 - CAP_H / 2, z);
        halo(SPOT_HALO, [x, y - HEAD_L / 2 - HALO_DROP, z]);
      }
    } else {
      const shade = kit.surface(FINISH[f.finish], { side: THREE.DoubleSide, emissive: warm, emissiveIntensity: 0 });
      lamp.bodies.push(shade);
      const dome = tag(new THREE.Mesh(domeGeo, shade), 'fixture');
      dome.position.set(x, y - SHADE_H / 2, z);
      dome.scale.set(1, SHADE_H / (SHADE_W / 2), 1);
      const lines = new THREE.LineSegments(weaveGeo, weave);
      lines.userData.part = 'weave';
      dome.add(lines);
      const top = y + SHADE_H / 2;
      if (cut > top) {
        const c = tag(new THREE.Mesh(cordGeo, cord), 'cord');
        c.position.set(x, (top + cut) / 2, z);
        c.scale.set(1, cut - top, 1);
      }
      halo(PENDANT_HALO, [x, y - SHADE_H / 2 - HALO_DROP, z]);
    }
    return lamp;
  });

  const bound = new Map();
  const apply = lamp => {
    const g = lamp.glow;
    lamp.mats.forEach(([m, k]) => m.color.copy(warm).multiplyScalar(g * k));
    lamp.sprites.forEach(m => m.color.copy(warm).multiplyScalar(g * HALO_GLOW));
    lamp.bodies.forEach(m => { m.emissiveIntensity = g * BODY_GLOW; });
    // an unlit lamp's glows are not drawn at all
    lamp.objects.forEach(o => { o.visible = g > 0; });
  };
  lamps.forEach(apply);
  // a material the ground storey's lamps share with an upper one's would fade with that band
  B.separate();
  return {
    id: 'fixtures',
    group,
    lift,
    lifts: B.lifts,
    markers(markers) {
      bound.clear();
      // several lights may switch one lamp: the brightest counts
      markers.forEach(m => { if (m.fixture) bound.set(m.fixture, Math.max(bound.get(m.fixture) ?? 0, m.state === 'on' ? (m.level ?? 1) : 0)); });
    },
    update(dt, k) {
      let moving = false;
      lamps.forEach(lamp => {
        const goal = bound.has(lamp.f.id) ? bound.get(lamp.f.id) : lamp.f.night === false ? 0 : state.night || 0;
        if (kit.near(lamp.glow, goal)) {
          if (lamp.glow === goal) return;
          lamp.glow = goal;
        } else {
          lamp.glow += (goal - lamp.glow) * k;
          moving = true;
        }
        apply(lamp);
      });
      return moving;
    }
  };
}
