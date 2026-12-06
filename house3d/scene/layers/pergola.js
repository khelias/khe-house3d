// The pergola: wall beam on the rect's north edge, posts on the south edge. The louvres keep a
// fixed angle because the pergola reports no position. Its LED glows with the marker whose role
// is 'pergola-light'; live is true while it glows, fading out included. The light falls down: a
// lit style lays a warm pool on the terrace under each module, and nothing glows above the strip. In
// Foto at the high tier each module also holds a real SpotLight (look.realLight) under its frame,
// lighting what is under it, its intensity following the LED the way the pool's opacity does.
const POOL_Y = 0.14; // over the terrace deck (0.12), as the lights layer's pools
const SPOT = { color: '#ffc27a', power: 10, reach: 8, angle: 1.38, penumbra: 1.0, under: 0.25 };
const POOL_FULL = 0.26; // the pool's opacity at the LED's full level (soft diffuse terrace glow)
const POOL_SPILL = 2.2; // the pool reaches this far past a module's frame in each direction
export default function build({ THREE, kit, C, model, look }) {
  const p = (model.site || {}).pergola;
  if (!p) return null;
  const { basic, lineMat, edges, near } = kit;
  const lit = look.lit;
  // the lit styles: in the casings' surface (kit.trim: trim when the look names it, else the
  // frame's), casting shadows, no outlines
  const box = lit ? (g, m, _e, r, y) => { const s = kit.solid(g, m, r, y); s.castShadow = true; return s; } : kit.box;
  const group = new THREE.Group();
  const trimM = lit ? kit.surface(kit.trim.surface) : null;
  const frameM = trimM || basic({ color: C.wall, opacity: 0.35 });
  const frameE = lineMat({ color: C.line, opacity: 0.75 });
  const ledMat = lineMat({ color: C.amber, opacity: 0 });
  const pools = [], spots = [];
  const [x0, z0, x1, z1] = p.rect, Hp = p.height, n = p.modules || 1;
  const W = (x1 - x0) / n, D = z1 - z0;
  const slatM = trimM || basic({ color: C.wall, opacity: 0.3, side: THREE.DoubleSide });
  const slatE = lineMat({ color: C.lineSoft, opacity: 0.6 });
  const posts = Array.from({ length: n + 1 }, (_, i) => x0 + i * W);
  posts.forEach(x => box(group, frameM, frameE, [x - 0.08, z1 - 0.16, x + 0.08, z1], [0, Hp]));
  box(group, frameM, frameE, [x0 - 0.08, z1 - 0.16, x1 + 0.08, z1], [Hp - 0.22, Hp]);
  box(group, frameM, frameE, [x0 - 0.08, z0, x1 + 0.08, z0 + 0.12], [Hp - 0.22, Hp]);
  posts.forEach(x => box(group, frameM, frameE, [x - 0.08, z0, x + 0.08, z1], [Hp - 0.22, Hp]));
  const slats = Math.floor((D - 0.35) / 0.2) + 1;
  // one additive pool for every module, over the terrace (the lights layer's pool look), a
  // transparent glow part that never takes a bake
  const poolM = lit ? basic({
    map: kit.canvasTexture(128, [[0, 'rgba(255,208,142,0.82)'], [0.38, 'rgba(255,194,118,0.34)'], [0.72, 'rgba(255,184,102,0.09)'], [1, 'rgba(255,180,90,0)']]),
    opacity: 0, blending: THREE.AdditiveBlending
  }) : null;
  const poolGeo = lit ? kit.keep(new THREE.PlaneGeometry(W + POOL_SPILL, D + POOL_SPILL)) : null;
  for (let u = 0; u < n; u++) {
    for (let i = 0; i < slats; i++) {
      const geo = new THREE.BoxGeometry(W - 0.18, 0.025, 0.19);
      const s = new THREE.Mesh(geo, slatM);
      s.position.set(x0 + u * W + W / 2, Hp - 0.1, z0 + 0.25 + i * 0.2);
      s.rotation.x = 0.6;
      if (lit) s.castShadow = true;
      else s.add(edges(geo, slatE));
      group.add(s);
    }
    const lx0 = x0 + u * W + 0.12, lx1 = x0 + (u + 1) * W - 0.12, y = Hp - 0.23, a = z0 + 0.18, b = z1 - 0.2;
    const pts = [[lx0, a], [lx1, a], [lx1, a], [lx1, b], [lx1, b], [lx0, b], [lx0, b], [lx0, a]].map(([x, z]) => new THREE.Vector3(x, y, z));
    group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), ledMat));
    if (lit) {
      const pool = new THREE.Mesh(poolGeo, poolM);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x0 + (u + 0.5) * W, POOL_Y, (z0 + z1) / 2);
      pool.renderOrder = 2;
      pool.userData.part = 'pool';
      pool.castShadow = pool.receiveShadow = false;
      group.add(pool);
      pools.push(pool);
      const spot = look.realLight(new THREE.SpotLight(SPOT.color, 0, SPOT.reach, SPOT.angle, SPOT.penumbra));
      if (spot) {
        const sx = x0 + (u + 0.5) * W, sz = (z0 + z1) / 2;
        spot.position.set(sx, Hp - SPOT.under, sz);
        // three reads the target's world matrix, so it stands in the group straight below
        spot.target.position.set(sx, 0, sz);
        group.add(spot, spot.target);
        spots.push(spot);
      }
    }
  }

  let light = 0;
  return {
    id: 'pergola',
    group,
    markers(list) {
      const led = list.find(m => m.role === 'pergola-light');
      light = led && led.state === 'on' ? (led.level ?? 1) : 0;
    },
    update(dt, k) {
      let moving = false;
      const led = light ? 0.35 + 0.65 * light : 0;
      if (!near(ledMat.opacity, led)) { ledMat.opacity += (led - ledMat.opacity) * k; moving = true; }
      const glow = light ? POOL_FULL * (0.35 + 0.65 * light) : 0;
      if (poolM && !near(poolM.opacity, glow)) { poolM.opacity += (glow - poolM.opacity) * k; moving = true; }
      pools.forEach(p => { p.visible = poolM.opacity > 0.002; });
      spots.forEach(l => { l.intensity = SPOT.power * (poolM.opacity / POOL_FULL); });
      return moving;
    },
    get live() { return light > 0 || !near(ledMat.opacity, 0) || (!!poolM && !near(poolM.opacity, 0)); }
  };
}
