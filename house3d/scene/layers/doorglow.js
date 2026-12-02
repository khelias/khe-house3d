// An open exterior door glows red: each 'door' marker in 'alert' lights the door or glass door
// opening in an exterior wall (kit.exterior, the building layer's rule: never a panel or inner wall)
// nearest to it in plan, within MATCH, on its storey: its room's, else the storey whose floor is the
// highest at or below its pos. A lit opening gets a red pane on both faces of the wall, its outline
// and a soft halo drawn over everything, so through the roof and the walls it reads as a door. Each
// opening is on its storey's band (ctx.bands), so it lifts with it, and has materials of its own.
// It eases in and out by colour towards black and the halo's opacity, never a mesh's opacity, which
// a lifted band's fade owns; a dark opening is not drawn. An opening whose band is faded at all
// eases out, and api.lit(id) is null for it, so the overlay draws that marker as before.
// live is true while an opening glows, easing out included.
// api.lit(markerId) -> the lit opening's centre [x, y, z] at GLOW_AT of its height, or null: the
// overlay draws that marker as a ghost there (scene/overlay.js). Every style draws it with unlit
// materials; the studio stage does not build it.
const MATCH = 1.6; // metres in plan from the marker's pos to the opening's centre
const RED = '#ff3b2f';
const PANE = 0.75, OUTLINE = 0.7, HALO_OPACITY = 0.9; // at full glow
const INSET_W = 0.92, INSET_H = 0.96, BAR = 0.09, PANE_OUT = 0.03, HALO = 5.5, GLOW_AT = 0.6;
const SHOWN = 0.99; // a band's fade at or above which it counts as fully there
const EASE = 15; // per second: the glow is 95% there or gone in 0.2 s

export default function build({ THREE, kit, model, state, storeys: st, bands, levelOf }) {
  const openings = [];
  (model.walls || []).forEach(w => {
    if (!kit.exterior(w) || !Array.isArray(w.a) || !Array.isArray(w.b)) return;
    const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1], len = Math.hypot(dx, dz);
    if (!(len > 0)) return;
    const ux = dx / len, uz = dz / len, storey = levelOf(w), s = st.list[storey] || st.list[st.ground];
    (w.openings || []).forEach(o => {
      if ((o.kind !== 'door' && o.kind !== 'glassdoor') || !(o.w > 0) || !(o.h > 0)) return;
      const x = w.a[0] + ux * o.c, z = w.a[1] + uz * o.c, y0 = s.floor + (o.sill || 0);
      openings.push({ x, z, y0, at: [x, y0 + o.h * GLOW_AT, z], storey: s.index, w: o.w, h: o.h, t: w.t || 0, ux, uz });
    });
  });
  if (!openings.length) return null;

  const group = new THREE.Group(), lift = new THREE.Group();
  const B = bands(group, lift);
  const red = new THREE.Color(RED);
  const haloTex = kit.canvasTexture(128, [[0, 'rgba(255,60,40,0.95)'], [0.3, 'rgba(255,55,40,0.5)'], [1, 'rgba(255,50,40,0)']]);
  const lit = openings.map(d => {
    const g = new THREE.Group();
    g.position.set(d.x, d.y0, d.z);
    g.rotation.y = Math.atan2(-d.uz, d.ux);
    g.visible = false;
    g.userData.part = 'doorglow';
    const pane = kit.basic({ color: 0x000000, opacity: PANE, side: THREE.DoubleSide });
    const outline = kit.basic({ color: 0x000000, opacity: OUTLINE, depthTest: false, side: THREE.DoubleSide });
    const halo = kit.keep(new THREE.SpriteMaterial({ map: haloTex, color: red, transparent: true, opacity: 0, depthWrite: false, depthTest: false }));
    const W = d.w * INSET_W, H = d.h * INSET_H;
    const paneGeo = new THREE.PlaneGeometry(W, H);
    [-1, 1].forEach(s => {
      const m = new THREE.Mesh(paneGeo, pane);
      m.position.set(0, H / 2, s * (d.t / 2 + PANE_OUT));
      m.userData.part = 'pane';
      g.add(m);
    });
    // the opening's outline over everything, so through a roof it reads as a door, not a sticker
    [[W, BAR, 0, H - BAR / 2], [W, BAR, 0, BAR / 2], [BAR, H, -W / 2 + BAR / 2, H / 2], [BAR, H, W / 2 - BAR / 2, H / 2]].forEach(([bw, bh, bx, by]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), outline);
      m.position.set(bx, by, 0);
      m.renderOrder = 20;
      m.userData.part = 'outline';
      g.add(m);
    });
    const sp = new THREE.Sprite(halo);
    sp.position.set(0, d.h * GLOW_AT, 0);
    sp.scale.set(HALO, HALO, 1);
    sp.renderOrder = 21;
    sp.userData.part = 'halo';
    g.add(sp);
    g.traverse(o => { o.castShadow = o.receiveShadow = false; });
    B.of(d.storey).add(g);
    return { d, g, pane, outline, halo, glow: 0, on: false };
  });
  B.separate();

  const apply = o => {
    o.pane.color.copy(red).multiplyScalar(o.glow);
    o.outline.color.copy(red).multiplyScalar(o.glow);
    o.halo.opacity = HALO_OPACITY * o.glow;
    o.g.visible = o.glow > 0;
  };
  // a storey's contents sit in the group (the lowest) or band s - 1, which fades when it lifts
  const shown = s => s <= 0 || state.bandFade(s - 1) >= SHOWN;

  const roomById = Object.fromEntries((model.rooms || []).map(r => [r.id, r]));
  const storeyAt = m => {
    if (m.room && roomById[m.room]) return levelOf(roomById[m.room]);
    const below = st.list.filter(s => s.floor <= m.pos[1] + 0.01);
    return below.length ? below.reduce((a, b) => (b.floor > a.floor ? b : a)).index : 0;
  };
  const byMarker = new Map(); // marker id -> its lit opening
  return {
    id: 'doorglow',
    group,
    lift,
    lifts: B.lifts,
    markers(list) {
      byMarker.clear();
      lit.forEach(o => { o.on = false; });
      (list || []).forEach(m => {
        if (m.icon !== 'door' || m.state !== 'alert' || !Array.isArray(m.pos) || m.pos.length !== 3) return;
        const s = storeyAt(m);
        let best = null, bd = MATCH;
        lit.forEach(o => {
          if (o.d.storey !== s) return;
          const dd = Math.hypot(o.d.x - m.pos[0], o.d.z - m.pos[2]);
          if (dd <= bd) { bd = dd; best = o; }
        });
        if (best) { best.on = true; byMarker.set(m.id, best); }
      });
    },
    update(dt, k) {
      let moving = false;
      // never slower than the core's step, which is 1 under reduced motion
      const step = Math.max(k, 1 - Math.exp(-dt * EASE));
      lit.forEach(o => {
        const goal = o.on && shown(o.d.storey) ? 1 : 0;
        if (kit.near(o.glow, goal)) {
          if (o.glow === goal) return;
          o.glow = goal;
        } else {
          o.glow += (goal - o.glow) * step;
          moving = true;
        }
        apply(o);
      });
      return moving;
    },
    get live() { return lit.some(o => o.on || o.glow > 0); },
    api: {
      lit(id) {
        const o = byMarker.get(id);
        if (!o || !shown(o.d.storey)) return null;
        return o.d.at;
      }
    }
  };
}
