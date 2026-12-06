// The outdoor luminaires (site.lights) and the lamp posts' heads (site.props, through the props
// layer's api.lamps()), a view effect of the dark: in the lit styles each is a small fixture in the
// frame's colour. A wall luminaire (facade up/down sconce) has a dark housing with glowing top and
// bottom lenses, projects wide soft triangular up-and-down warm washes onto the wall behind it
// (clipped to the roof underside above and ground below) with an outward ambient halo and a faint
// diffuse bounce on the ground. Ceiling luminaires and lamp posts cast wide, soft, diffuse ambient
// pools and subtle halos. All scale with ctx.state.night and ease like a room's glow. They follow
// no HA entity and use no real-time lights. The simple style has no night, so there the layer is an
// empty group.
const DISC_R = 0.12, DISC_H = 0.03; // a ceiling light
const BOX = [0.10, 0.16, 0.09]; // a wall light: width, height, depth out from the wall
const LENS = [0.08, 0.008, 0.07]; // top and bottom glowing lens caps on a wall light
const HALO = 0.52, WALL_HALO = 0.85; // the halo sprite's size in metres
const POOL_Y = 0.14; // over the decks (0.12) and the step (0.115), so it shows on them
// diffuse pool diameters: wide and soft so lights blend instead of reading as spots
const POOL = 4.6, WALL_POOL = 4.2;
// up/down wall wash cone: generous architectural opening angle with feathered outer ambient spill,
// cropped cleanly to the available wall height above and below the sconce
const CONE_L = 2.1, CONE_W = 2.8, CONE_UP_MAX = 1.5, CONE_OFF = 0.014, CONE_PX = 128;
const WARM = '#ffcf8a', FIXTURE_GLOW = 2.2, HALO_OPACITY = 0.34, WALL_HALO_OPACITY = 0.30;
const POOL_OPACITY = 0.24, WALL_POOL_OPACITY = 0.10, CONE_OPACITY = 0.78;

// procedural triangular facade wash with feathered edges and soft outer ambient spill on the wall
// (v = 0 at fixture exit, v = 1 at far end)
function coneTexture(THREE, kit) {
  const S = CONE_PX, data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) {
    const v = (j + 0.5) / S;
    const halfW = 0.065 + 0.365 * v;
    const axial = Math.pow(1 - v, 1.45) * (0.5 + 0.5 * Math.min(1, v * 12));
    for (let i = 0; i < S; i++) {
      const u = (i + 0.5) / S;
      const dx = Math.abs(u - 0.5);
      // main wide triangular beam with soft feathered edges
      const d = dx / halfW;
      const beam = d < 1 ? axial * Math.pow(1 - d, 1.55) : 0;
      // gentle wide ambient spill across the wall outside the primary cone
      const radial = Math.hypot(dx * 2.1, v * 1.15);
      const spill = radial < 1 ? 0.28 * Math.pow(1 - radial, 2.2) * (1 - v) : 0;
      const a = Math.min(1, beam + spill);
      const core = Math.pow(Math.max(0, 1 - v * 1.3), 2) * Math.max(0, 1 - d);
      const r = 255;
      const g = Math.round(192 + 40 * core);
      const b = Math.round(115 + 70 * core);
      data.set([r, g, b, Math.round(a * 255)], (j * S + i) * 4);
    }
  }
  const tex = kit.keep(new THREE.DataTexture(data, S, S, THREE.RGBAFormat));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// a cropped plane from y = 0 to y = dir * h, width CONE_W, mapping v from 0 (at fixture) to h / CONE_L
function conePlane(THREE, kit, h, dir) {
  const t = Math.min(1, h / CONE_L);
  const geo = kit.keep(new THREE.PlaneGeometry(CONE_W, h));
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const isTop = uv.getY(i) > 0.5;
    uv.setY(i, dir > 0 ? (isTop ? t : 0) : (isTop ? 0 : t));
  }
  geo.translate(0, (dir * h) / 2, 0);
  return geo;
}

// find the wall top (already roof-gap adjusted by roof.topFn) above an exterior wall fixture at
// (x, y, z) facing (dx, dz), filtering to parallel exterior walls so perpendicular partitions and
// lower-storey walls do not mis-clip the wash
function wallTopAt(model, roof, kit, x, y, z, dx, dz, fallback) {
  if (!roof || !Array.isArray(model.walls)) return fallback;
  const px = x - dx * 0.2, pz = z - dz * 0.2;
  let bestTop = -Infinity;
  for (const w of model.walls) {
    if (!w || !w.a || !w.b || !kit.exterior(w)) continue;
    if (typeof w.top === 'string' && !(roof.fns && roof.fns[w.top])) continue;
    const ax = w.a[0], az = w.a[1], bx = w.b[0], bz = w.b[1];
    const vx = bx - ax, vz = bz - az, len = Math.hypot(vx, vz);
    if (len < 1e-6 || Math.abs((vx * dx + vz * dz) / len) > 0.3) continue;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (len * len)));
    const dist = Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
    if (dist > 0.45) continue;
    const top = roof.topFn(w.top)(x, z);
    if (Number.isFinite(top) && top > y && top > bestTop) bestTop = top;
  }
  return bestTop > -Infinity ? bestTop : fallback;
}

export default function build({ THREE, kit, model, state, look, layer, roof }) {
  const props = look.lit && layer('props');
  const lamps = (props && props.api && props.api.lamps()) || [];
  const lights = [...(Array.isArray((model.site || {}).lights) ? model.site.lights : []), ...lamps];
  if (!lights.length) return null;
  const group = new THREE.Group();
  if (!look.lit) return { id: 'lights', group };

  const bodyMat = kit.surface('frame');
  const fixture = kit.surface('frame', { emissive: new THREE.Color(WARM), emissiveIntensity: 0 });
  const haloTex = kit.canvasTexture(64, [[0, 'rgba(255,224,168,0.85)'], [0.32, 'rgba(255,204,132,0.34)'], [0.68, 'rgba(255,190,110,0.09)'], [1, 'rgba(255,185,95,0)']]);
  const poolTex = kit.canvasTexture(128, [[0, 'rgba(255,212,148,0.82)'], [0.32, 'rgba(255,198,126,0.38)'], [0.65, 'rgba(255,186,108,0.11)'], [1, 'rgba(255,180,90,0)']]);
  const halo = kit.keep(new THREE.SpriteMaterial({
    map: haloTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  const wallHalo = kit.keep(new THREE.SpriteMaterial({
    map: haloTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  const pool = kit.basic({ map: poolTex, opacity: 0, blending: THREE.AdditiveBlending });
  const wallPool = kit.basic({ map: poolTex, opacity: 0, blending: THREE.AdditiveBlending });
  const cone = kit.basic({
    map: coneTexture(THREE, kit),
    opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
  });
  // one geometry per shape, shared by every light
  const boxGeo = kit.keep(new THREE.BoxGeometry(...BOX)), lensGeo = kit.keep(new THREE.BoxGeometry(...LENS));
  const discGeo = kit.keep(new THREE.CylinderGeometry(DISC_R, DISC_R, DISC_H, 20)), lampGeo = kit.keep(new THREE.CylinderGeometry(1, 1, 1, 20));
  const poolGeo = kit.keep(new THREE.PlaneGeometry(POOL, POOL)), wallPoolGeo = kit.keep(new THREE.PlaneGeometry(WALL_POOL, WALL_POOL));
  const glows = [];
  const tag = (o, part) => { o.userData.part = part; o.castShadow = o.receiveShadow = false; group.add(o); return o; };

  lights.forEach(l => {
    const [x, y, z] = l.pos;
    if (l.kind === 'wall') {
      if (!Array.isArray(l.face) || l.face.length < 2) return;
      const n = Math.hypot(l.face[0], l.face[1]);
      if (!(n > 1e-6)) return;
      const dx = l.face[0] / n, dz = l.face[1] / n;
      const turn = Math.atan2(dx, dz);
      const bx = x + (dx * BOX[2]) / 2, bz = z + (dz * BOX[2]) / 2;
      const box = tag(new THREE.Mesh(boxGeo, bodyMat), 'fixture');
      box.position.set(bx, y, bz);
      box.rotation.y = turn;
      [-1, 1].forEach(s => {
        const lens = tag(new THREE.Mesh(lensGeo, fixture), 'lens');
        lens.position.set(bx, y + s * (BOX[1] / 2 + LENS[1] / 2), bz);
        lens.rotation.y = turn;
      });
      // soft outward ambient halo at the sconce
      const sp = tag(new THREE.Sprite(wallHalo), 'halo');
      sp.position.set(x + dx * (BOX[2] + 0.08), y, z + dz * (BOX[2] + 0.08));
      sp.scale.set(WALL_HALO, WALL_HALO, 1);
      // subtle diffuse ambient bounce on the ground in front of the wall (edge at wall face)
      const wp = tag(new THREE.Mesh(wallPoolGeo, wallPool), 'pool');
      wp.rotation.x = -Math.PI / 2;
      wp.position.set(x + (dx * WALL_POOL) / 2, POOL_Y, z + (dz * WALL_POOL) / 2);
      wp.renderOrder = 2;
      glows.push(sp, wp);
      // wide soft triangular up & down washes along the facade wall
      const topY = y + BOX[1] / 2, botY = y - BOX[1] / 2;
      const roofY = wallTopAt(model, roof, kit, x, y, z, dx, dz, topY + CONE_UP_MAX);
      const upH = Math.max(0.12, Math.min(CONE_UP_MAX, roofY - topY));
      const downH = Math.max(0.2, Math.min(CONE_L, botY - 0.14));
      const wx = x + dx * CONE_OFF, wz = z + dz * CONE_OFF;
      [[upH, 1, topY], [downH, -1, botY]].forEach(([h, dir, ay]) => {
        const wash = tag(new THREE.Mesh(conePlane(THREE, kit, h, dir), cone), 'wash');
        wash.position.set(wx, ay, wz);
        wash.rotation.y = turn;
        wash.renderOrder = 2;
        glows.push(wash);
      });
      return;
    }
    let at, ground;
    if (l.kind === 'lamp') {
      const head = tag(new THREE.Mesh(lampGeo, fixture), 'fixture');
      head.position.set(x, y + l.h / 2, z);
      head.scale.set(l.r, l.h, l.r);
      at = head.position.toArray();
      ground = [x, z];
    } else {
      const disc = tag(new THREE.Mesh(discGeo, fixture), 'fixture');
      disc.position.set(x, y - DISC_H / 2, z);
      at = [x, y - DISC_H - 0.05, z];
      ground = [x, z];
    }
    const sp = tag(new THREE.Sprite(halo), 'halo');
    sp.position.set(...at);
    sp.scale.set(HALO, HALO, 1);
    const p = tag(new THREE.Mesh(poolGeo, pool), 'pool');
    p.rotation.x = -Math.PI / 2;
    p.position.set(ground[0], POOL_Y, ground[1]);
    p.renderOrder = 2;
    glows.push(sp, p);
  });

  let glow = 0;
  return {
    id: 'lights',
    group,
    update(dt, k) {
      const goal = state.night || 0;
      let moving = false;
      if (kit.near(glow, goal)) glow = goal;
      else { glow += (goal - glow) * k; moving = true; }
      fixture.emissiveIntensity = glow * FIXTURE_GLOW;
      halo.opacity = glow * HALO_OPACITY;
      wallHalo.opacity = glow * WALL_HALO_OPACITY;
      pool.opacity = glow * POOL_OPACITY;
      wallPool.opacity = glow * WALL_POOL_OPACITY;
      cone.opacity = glow * CONE_OPACITY;
      // by day the halos, washes and pools are not drawn at all
      glows.forEach(o => { o.visible = glow > 0; });
      return moving;
    }
  };
}
