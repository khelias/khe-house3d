// The page half of the stills export (scripts/house3d-stills-export.mjs drives it, the Vite config
// beside it bundles it with the runtime and three.js into the view folder as stills.js). It mounts
// the model as the HA card's tablet hero does and writes the live scene out for
// scripts/house3d_stills.py:
//   scene.json  meshes (offsets into scene.bin; their group, lift band and mover), materials, textures, the camera, the home view, where the car parks
//   scene.bin   positions, normals, uvs, colours, indices (float32/uint32)
//   tex<i>.png  each photograph read back from the GPU and each procedural pattern drawn, top row first
//   lights.json the winter layer's LEDs and the luminaires' halo centres
// A v2 material is a node graph Blender cannot read, so each one is described from what the theme
// built it from: the batch's class (lit class, `+`, photograph) and every vertex's role. Unlit
// materials (glows, the floor's shade, the sky) are left out, and so are the detail photographs the
// theme multiplies over the house's surfaces in world space.
import { Box3, Color, Mesh, NoColorSpace, OrthographicCamera, PlaneGeometry, RenderTarget, Scene, SRGBColorSpace, Vector3 } from 'three';
import { MeshBasicNodeMaterial, NoToneMapping } from 'three/webgpu';
import { texture, uv, vec4, float } from 'three/tsl';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { createViewer } from '../src/runtime/index.ts';
import { collectParts, isLight, ROLES } from '../src/compiler/index.ts';
import { OPACITY, roleColor } from '../src/materials/finishes.ts';
import { CARD_FILES, CARD_OF } from '../src/materials/photo/cards.ts';
import { SURFACES, splitClass } from '../src/materials/photo/details.ts';
import { MODELS, mapFile } from '../src/materials/photo/props.ts';
import { patternFor } from '../src/materials/tsl/index.ts';

const ASSETS = 'assets/';
// the HA card's tablet hero (khe-home-assistant card/src/config.ts, heroMount and viewerOptions)
const HERO = { theme: 'photo', quality: 'low', season: 'winter', off: ['future'], snowfall: false, homeMargin: 0.04, assets: ASSETS, reduceMotion: true };
// the rooms' glass glow (src/materials/lit.ts ROOM_GLOW) and how strongly a surface photograph's
// normal map bends it (src/materials/photo/theme.ts NORMAL)
const ROOM_GLOW = '#ffb45a', SURFACE_NORMAL = 0.6;
// each pattern's tile in metres and the pixels it is drawn at (v1's texture sizes, which the
// renderer's groove widening was tuned to)
const TILES = {
  cladding: [2, 512], roof: { seam: [2, 512], tile: [1.8, 512] }, deck: [1.4, 512], staves: [0.9, 256], planks: [2.4, 1024],
  tiles: [2.4, 512], splash: [1.2, 512], pavers: [0.9, 512], mesh: [0.2, 256]
};
// a pattern's shade is divided by its mean and so passes 1: it is drawn this much darker and the
// material's colour makes it up (the boards stay under 1, which the groove widening reads)
const HEADROOM = 1.25;
const SNOW_ROLES = ['snow', 'farSnow', 'dust'];

const idle = { count: 0 };
const wait = async (done, seconds, what) => {
  for (let i = 0; i < seconds * 20 && !done(); i++) await new Promise(r => setTimeout(r, 50));
  if (!done()) throw new Error(`${what} in ${seconds} s`);
};

/** The model mounted on el as the card's tablet hero mounts it, the car away; `layers` switches on
 * what the hero leaves off (`future`, for the bake's Tulevik); in `summer` nothing of winter is drawn. */
export async function mount(el, model, layers = [], season = HERO.season) {
  const off = HERO.off.filter(l => !layers.includes(l));
  const viewer = await createViewer(el, model, { ...HERO, off, season, car: 'away', onIdle: () => { idle.count++; } });
  if (viewer.failed) throw new Error('mount failed: neither WebGPU nor WebGL2');
  return viewer;
}

/** Sets the car and waits for the view to settle; a model without a car ignores it. */
export async function setCar(viewer, state) {
  const want = idle.count + 1;
  viewer.setCar(state);
  viewer.invalidate();
  await wait(() => idle.count >= want && viewer.carState() !== 'driving', 30, 'the view did not settle');
}

// draws a node over a quad whose uv runs 0 to `span` into a render target and reads it back, top row first
async function draw(renderer, node, w, h, srgb, span = 1) {
  const target = new RenderTarget(w, h, { colorSpace: srgb ? SRGBColorSpace : NoColorSpace, depthBuffer: false });
  const geometry = new PlaneGeometry(2, 2), at = geometry.attributes.uv;
  for (let i = 0; i < at.count; i++) at.setXY(i, at.getX(i) * span, at.getY(i) * span);
  const material = new MeshBasicNodeMaterial();
  material.fragmentNode = node;
  const scene = new Scene().add(new Mesh(geometry, material));
  const previous = renderer.getRenderTarget(), tone = renderer.toneMapping;
  renderer.toneMapping = NoToneMapping;
  renderer.setRenderTarget(target);
  renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, -1, 1));
  const read = await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h);
  renderer.setRenderTarget(previous);
  renderer.toneMapping = tone;
  target.dispose();
  geometry.dispose();
  material.dispose();
  // WebGPU pads each row to 256 bytes
  const stride = read.length > w * h * 4 ? Math.ceil((w * 4) / 256) * 256 : w * 4;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(read.subarray(y * stride, y * stride + w * 4), y * w * 4);
  return out;
}

const flipRows = (px, w, h) => {
  const out = new Uint8ClampedArray(px.length);
  for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  return out;
};

/** Writes one car state's export through put(name, body). Returns what it wrote, for the log. */
export async function exportScene(viewer, put, layers = []) {
  const { renderer, camera, model, compiled } = viewer, finish = compiled.finish;
  const loader = new KTX2Loader().setTranscoderPath(`${ASSETS}basis/`).detectSupport(renderer);
  // the two backends read a render target back from opposite ends
  const probe = await draw(renderer, vec4(uv().y, 0, 0, 1), 64, 64, false);
  const bottomUp = probe[0] < probe[63 * 64 * 4];

  const textures = [], textureIds = new Map();
  async function textureOut(key, srgb, w, h, node, span) {
    let px = await draw(renderer, node, w, h, srgb, span);
    if (bottomUp) px = flipRows(px, w, h);
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    canvas.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
    const name = `tex${textures.length}.png`;
    await put(name, await new Promise(r => canvas.toBlob(r, 'image/png')));
    textureIds.set(key, textures.length);
    textures.push({ name, srgb, w, h });
  }
  // a photograph from the assets, at most 2048 px, as { id, m } with its uv matrix (3x3, column order)
  async function photo(file, repeat = 1) {
    if (!textureIds.has(file)) {
      const t = await loader.loadAsync(ASSETS + file);
      const { width, height } = t.mipmaps?.[0] ?? t.image, k = Math.min(1, 2048 / Math.max(width, height));
      await textureOut(file, t.colorSpace === SRGBColorSpace, Math.round(width * k), Math.round(height * k), texture(t, uv()));
      t.dispose();
    }
    return { id: textureIds.get(file), m: [repeat, 0, 0, 0, repeat, 0, 0, 0, 1] };
  }
  // a lit class's procedural pattern drawn over one tile, or null for a plain class
  async function pattern(lit) {
    const tile = lit === 'roof' ? TILES.roof[finish.roof.pattern] : TILES[lit];
    const p = tile && patternFor(lit, finish);
    if (!p?.color) return null;
    const [metres, px] = tile, scale = lit === 'cladding' ? 1 : HEADROOM, key = `pattern:${lit}`;
    if (!textureIds.has(key)) await textureOut(key, true, px, px, vec4(p.color.div(scale), p.alpha ?? float(1)), metres);
    return { map: { id: textureIds.get(key), m: [1 / metres, 0, 0, 0, 1 / metres, 0, 0, 0, 1] }, scale };
  }

  const materials = [], materialIds = new Map();
  async function materialOut(key, describe) {
    if (!materialIds.has(key)) {
      const d = {
        role: null, glass: false, snow: false, dust: false, mean: null, color: [1, 1, 1], rough: 1, metal: 0,
        opacity: 1, transparent: false, alphaTest: 0, vc: true, emissive: [0, 0, 0], emI: 1, normalScale: [1, 1],
        map: null, normalMap: null, roughnessMap: null, alphaMap: null, ...(await describe())
      };
      materialIds.set(key, materials.length);
      materials.push(d);
    }
    return materialIds.get(key);
  }

  // a batch's vertices of one role (and, for glass, in a room or not)
  async function classMaterial(m, cls, role, inRoom) {
    const { lit, photo: name } = splitClass(cls), base = lit.split(':')[0];
    // only a room's glass lights up at night, not the car's
    const glass = base === 'glass' && inRoom, card = base === 'card';
    return materialOut(`${cls}|${role}|${glass}`, async () => {
      const d = {
        role, rough: m.roughness, metal: m.metalness, transparent: m.transparent, alphaTest: m.alphaTest,
        opacity: OPACITY[base] ?? 1, snow: SNOW_ROLES.includes(role), dust: role === 'dust', glass
      };
      if (glass) d.emissive = new Color(ROOM_GLOW).toArray();
      const surface = SURFACES[name];
      if (card) {
        const { layer, cut } = CARD_OF(role);
        d.map = await photo(CARD_FILES[layer]);
        d.alphaTest = cut;
      } else if (surface) {
        d.map = await photo(surface.map, surface.repeat);
        // as the theme: the paving keeps the model's colour with the photograph's mean divided out
        d.vc = !!surface.mean;
        if (surface.mean) d.mean = surface.mean;
        if (surface.tint) d.color = new Color(surface.tint).toArray();
        if (surface.rough) d.roughnessMap = await photo(surface.rough, surface.repeat);
        if (surface.normal) {
          d.normalMap = await photo(surface.normal, surface.repeat);
          d.normalScale = [SURFACE_NORMAL, SURFACE_NORMAL];
        }
      } else {
        const p = await pattern(base);
        if (p) {
          d.map = p.map;
          d.color = [p.scale, p.scale, p.scale];
        }
      }
      return d;
    });
  }

  // a glTF prop's part drawn by a material of its own
  async function propMaterial(m, kind, part) {
    return materialOut(`prop|${kind}|${part}`, async () => {
      const p = MODELS[kind]?.[part] ?? {};
      const d = { rough: m.roughness, metal: m.metalness, alphaTest: m.alphaTest, vc: false };
      if (!p.map) return { ...d, color: m.color.toArray() };
      d.map = await photo(mapFile(kind, part));
      if (p.tint) {
        d.color = roleColor(p.tint, finish).toArray();
        d.mean = p.mean;
      }
      if (p.normal) d.normalMap = await photo(mapFile(kind, part, '-normal'));
      return d;
    });
  }

  const meshes = [], chunks = [];
  let offset = 0;
  const push = arr => {
    const at = offset;
    chunks.push(arr);
    offset += arr.byteLength;
    return at;
  };
  const flat = (a, n) => Float32Array.from({ length: a.count * n }, (_, i) => a.getComponent(Math.floor(i / n), i % n));

  viewer.scene.updateMatrixWorld(true);
  const drawn = [];
  viewer.assembled.root.traverseVisible(o => { if (o.isMesh) drawn.push(o); });
  // the cut walls' caps are hidden under the roof: the bake opens the house, the stills leave them out
  viewer.assembled.root.traverse(o => { if (o.isMesh && o.userData.group === 'cuts' && !drawn.includes(o)) drawn.push(o); });
  for (const o of drawn.filter(x => x.material.isMeshStandardNodeMaterial)) {
    const g = o.geometry, a = g.attributes, n = a.position.count;
    const index = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: n }, (_, i) => i);
    // a batch, or a prop's parts drawn in a class, tells its roles per vertex; the other props are one material each
    const cls = o.userData.class ?? (a.role ? o.userData.prop : null);
    const uvs = a.uv ? flat(a.uv, 2) : null;
    const mats = [], groups = [];
    for (let t = 0; t < index.length; t += 3) {
      const v = index[t];
      const id = cls
        ? await classMaterial(o.material, cls, ROLES[Math.round(a.role.getX(v))], a.room ? a.room.getX(v) >= -0.5 : false)
        : await propMaterial(o.material, o.userData.kinds[0], o.userData.prop);
      let local = mats.indexOf(id);
      if (local < 0) local = mats.push(id) - 1;
      const last = groups[groups.length - 1];
      if (last && last[2] === local) last[1] += 3;
      else groups.push([t, 3, local]);
    }
    // the diagonal boards rise to the right on both faces of a wall: the theme negates u where the
    // uv is mirrored (a back face), so the export's uv is negated there
    if (cls && splitClass(cls).lit.startsWith('cladding') && finish.cladding.pattern === 'boards' && finish.cladding.angle_deg !== 0) unmirror(a, index, uvs);
    const { group, band, mover = null } = o.userData;
    const e = { group, band, mover, mats, groups, n, pos: push(flat(a.position, 3)), idxN: index.length, matrix: Array.from(o.matrixWorld.elements) };
    if (a.normal) e.nrm = push(flat(a.normal, 3));
    if (uvs) e.uv = push(uvs);
    if (a.color) {
      e.colN = a.color.itemSize;
      e.col = push(flat(a.color, a.color.itemSize));
    }
    e.idx = push(index);
    meshes.push(e);
  }
  loader.dispose();
  await put('scene.bin', new Blob(chunks));
  camera.updateMatrixWorld();
  await put('scene.json', JSON.stringify({
    meshes, materials, textures,
    camera: { fov: camera.fov, aspect: camera.aspect, matrix: Array.from(camera.matrixWorld.elements) },
    home: viewer.homeCamera(),
    car: compiled.movers.find(m => m.id === 'car') // where it parks: its pivot and yaw
  }));
  const lights = { leds: ledsOf(drawn), roofLeds: ledsOf(drawn.filter(o => o.userData.group === 'icicles')), lamps: lampsOf(model), ...(layers.includes('future') && { future: futureOf(model) }) };
  await put('lights.json', JSON.stringify(lights));
  return { backend: viewer.backend, meshes: meshes.length, materials: materials.length, textures: textures.length, bytes: offset, leds: lights.leds.length / 3, lamps: lights.lamps.length };
}

function unmirror(a, index, uvs) {
  const p = [new Vector3(), new Vector3(), new Vector3()], normal = new Vector3(), e = new Vector3(), f = new Vector3();
  const done = new Set();
  for (let t = 0; t < index.length; t += 3) {
    const [i, j, k] = [index[t], index[t + 1], index[t + 2]];
    [i, j, k].forEach((v, n) => p[n].fromBufferAttribute(a.position, v));
    normal.fromBufferAttribute(a.normal, i);
    const facing = e.subVectors(p[1], p[0]).cross(f.subVectors(p[2], p[0])).dot(normal);
    const det = (a.uv.getX(j) - a.uv.getX(i)) * (a.uv.getY(k) - a.uv.getY(i)) - (a.uv.getY(j) - a.uv.getY(i)) * (a.uv.getX(k) - a.uv.getX(i));
    if (facing * det >= 0) continue;
    for (const v of [i, j, k]) {
      if (done.has(v)) continue;
      done.add(v);
      uvs[v * 2] = -uvs[v * 2];
    }
  }
}

// each LED is two crossing quads of the `led` role in a glow batch, 12 vertices round its centre
function ledsOf(drawn) {
  const out = [], sum = new Vector3(), v = new Vector3(), led = ROLES.indexOf('led');
  for (const o of drawn) {
    const { role, position } = o.geometry.attributes;
    if (!o.userData.class?.startsWith('glow') || !role) continue;
    let n = 0;
    sum.set(0, 0, 0);
    for (let i = 0; i < position.count; i++) {
      if (Math.round(role.getX(i)) !== led) continue;
      sum.add(v.fromBufferAttribute(position, i));
      if (++n < 12) continue;
      sum.divideScalar(n).applyMatrix4(o.matrixWorld);
      out.push(...sum.toArray().map(x => +x.toFixed(3)));
      sum.set(0, 0, 0);
      n = 0;
    }
  }
  return out;
}

const round = v => +v.toFixed(3);
const middle = p => {
  p.geometry.computeBoundingBox();
  return p.geometry.boundingBox.getCenter(new Vector3());
};

// what the bake needs of the future layer, whose glows are not exported: where its bulbs, LED strips
// and the tub's water light stand, and what on the ground keeps the snow off
function futureOf(model) {
  const items = model.future?.items ?? [], bulbs = [], strips = [], tubs = [], rects = new Map();
  const parts = collectParts(model, ['future']);
  parts.forEach((p, i) => {
    const kind = items[p.ref?.id]?.kind, at = middle(p), box = p.geometry.boundingBox;
    if (p.tag === 'bulb') bulbs.push(at.toArray().map(round));
    else if (p.role === 'tubGlow' && p.tag === 'glow') tubs.push([round(at.x), round(at.y), round(at.z)]);
    else if (p.tag === 'led') {
      // a strip's pool is the next one of its item, out from the edge it hangs under
      const pool = parts.slice(i + 1).find(q => q.tag === 'pool' && q.ref?.id === p.ref?.id);
      const out = pool ? middle(pool).sub(at).setY(0).normalize() : new Vector3();
      const x = box.max.x - box.min.x, z = box.max.z - box.min.z;
      strips.push({ kind, at: at.toArray().map(round), half: x > z ? [round(x / 2), 0] : [0, round(z / 2)], out: [round(out.x), round(out.z)] });
    } else if (['tub', 'greenhouse', 'woodstore'].includes(kind) && !isLight(p.role) && box.min.y < 0.4) {
      // a tub's deck and walks keep their own outlines, a greenhouse or store is one
      const key = kind === 'tub' ? i : `item${p.ref.id}`;
      rects.set(key, (rects.get(key) ?? new Box3()).union(box));
    }
  });
  // the pv items that got panels: the engine leaves one off a roof's faces out
  const panels = [...new Set(parts.filter(p => items[p.ref?.id]?.kind === 'pv').map(p => p.ref.id))];
  return { bulbs, strips, tubs, panels, clear: [...rects.values()].map(r => [r.min.x, r.min.z, r.max.x, r.max.z].map(round)) };
}

// the batches keep no part names, so the luminaires' halos are found among the compiler's parts;
// a fixture with `night: false` is dark at night in the card, so it lights nothing here
function lampsOf(model) {
  const dark = new Set((model.fixtures ?? []).filter(f => f.night === false).map(f => `fixture:${f.id}`));
  return collectParts(model, ['lights', 'fixtures']).filter(p => p.tag === 'halo' && !dark.has(p.drive)).map(p => ({ p: middle(p).toArray().map(round) }));
}
