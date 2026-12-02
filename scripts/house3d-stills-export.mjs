// The stills' input (scripts/house3d-stills.sh runs it): a viewer folder's model mounted in the
// system Chrome, headless over the DevTools protocol, as the HA card's tablet hero mounts it (Foto,
// winter on, no falling snow or contact shadows, home margin 0.04) at the hero's size and DPR 2,
// at a fixed late-winter noon (night 0) under the overcast sky; once its look is in and the loop
// idles, its live three.js scene is written out for each car state, through view.three():
//   OUT/<car>/scene.json  meshes (offsets into scene.bin), materials, textures, the camera, the home view
//   OUT/<car>/scene.bin   positions, normals, uvs, colours, indices, instance matrices (float32/uint32)
//   OUT/<car>/tex<i>.png  each texture read back from the GPU, top row first
//   OUT/<car>/lights.json the winter layer's LED points and the outdoor luminaires' halos
// Lines, points, sprites and unlit meshes are left out of the scene: the camera fans, edge lines,
// the markers' helpers, the halos, pools and wall wash, which scripts/house3d_stills.py lights
// itself. Chrome is $CHROME, else the macOS app; WebGL readback needs its GPU, so run it outside
// the Bash sandbox.
//
// Usage: node scripts/house3d-stills-export.mjs VIEWDIR OUT --size WxH --place LAT,LON
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, createWriteStream } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { CARS } from './house3d-stills-frames.mjs';

// late winter, high enough for night 0 at any Estonian latitude; the export's sun is not the stills'
const NOON = '2027-03-01T10:30:00Z';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.ktx2': 'image/ktx2', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.png': 'image/png' };
const PAGE = '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000}#v{position:fixed;inset:0}</style><div id="v"></div>';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// the upload path's secret, so only this run's page writes into OUT
const TOKEN = randomBytes(16).toString('hex');

// mounts the model and waits for its look and an idle loop; runs in the page
const MOUNT = `(async () => {
  const H = await import('./house3d.js');
  const model = await (await fetch('./model.json')).json();
  let looked = false, idle = 0;
  const car = model.car && model.car.profile && model.car.path ? { profile: model.car.profile, path: model.car.path } : undefined;
  const view = H.mount(document.getElementById('v'), model, {
    style: 'photo', layers: { future: false, winter: true }, snowfall: false, ao: false, homeMargin: 0.04,
    car, surroundings: model.surroundings,
    onLook: () => { looked = true; }, onIdle: () => { idle++; }
  });
  if (view.failed) throw new Error('mount failed: no WebGL');
  const geo = model.georef || {};
  view.setSun({ lat: __LAT__, lon: __LON__, bearing: geo.x_axis_bearing_deg });
  view.setTime('${NOON}');
  view.setSky('overcast');
  // the car set and the loop idle after it, its look in; without a car, the first idle
  window.__stills = { view, setCar: async state => {
    for (let i = 0; i < 600 && !looked; i++) await new Promise(r => setTimeout(r, 100));
    if (!looked) throw new Error('the look did not load in 60 s');
    const want = car ? idle + 1 : 1;
    view.setCar(state);
    for (let i = 0; i < 300 && idle < want; i++) await new Promise(r => setTimeout(r, 100));
    if (idle < want) throw new Error('the view did not settle in 30 s');
    await new Promise(r => setTimeout(r, 300));
  } };
  return view.sun && view.sun.alt;
})()`;

// writes the scene, its textures and lights.json for one car state through POSTs; runs in the page
const EXPORT = car => `(async () => {
  const { view } = window.__stills, H = view.three(), T = H.THREE, R = H.renderer;
  const up = (name, body) => fetch('/up/${TOKEN}/${car}/' + name, { method: 'POST', body }).then(r => { if (!r.ok) throw new Error('upload ' + name); });
  const texIds = new Map(), textures = [], mats = new Map(), materials = [], meshes = [], chunks = [];
  let off = 0;
  const push = arr => { const o = off; chunks.push(arr); off += arr.byteLength; return o; };
  const flat = (a, n) => Float32Array.from({ length: a.count * n }, (_, i) => a.getComponent(Math.floor(i / n), i % n));
  // a texture drawn into a render target of its colour space at most 2048 px and read back
  async function texOut(t) {
    if (texIds.has(t)) return texIds.get(t);
    const id = textures.length;
    texIds.set(t, id);
    const img = t.image || {}, mip = t.mipmaps && t.mipmaps[0];
    let w = img.width || (mip && mip.width) || 512, h = img.height || (mip && mip.height) || 512;
    const k = Math.min(1, 2048 / Math.max(w, h));
    w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
    const srgb = t.colorSpace === T.SRGBColorSpace;
    const rt = new T.WebGLRenderTarget(w, h, { colorSpace: srgb ? T.SRGBColorSpace : T.NoColorSpace });
    const saved = { rep: t.repeat.clone(), offs: t.offset.clone(), rot: t.rotation, mau: t.matrixAutoUpdate, mat: t.matrix.clone() };
    t.repeat.set(1, 1); t.offset.set(0, 0); t.rotation = 0; t.matrixAutoUpdate = true; t.updateMatrix();
    const sc = new T.Scene(), cam = new T.OrthographicCamera(0, 1, 1, 0, -1, 1);
    const q = new T.Mesh(new T.PlaneGeometry(1, 1).translate(0.5, 0.5, 0), new T.MeshBasicMaterial({ map: t, toneMapped: false }));
    q.material.blending = T.NoBlending;
    sc.add(q);
    const prev = R.getRenderTarget(), tm = R.toneMapping;
    R.toneMapping = T.NoToneMapping;
    R.setRenderTarget(rt); R.clear(); R.render(sc, cam);
    const px = new Uint8Array(w * h * 4);
    R.readRenderTargetPixels(rt, 0, 0, w, h, px);
    R.setRenderTarget(prev); R.toneMapping = tm;
    t.repeat.copy(saved.rep); t.offset.copy(saved.offs); t.rotation = saved.rot; t.matrixAutoUpdate = saved.mau; t.matrix.copy(saved.mat);
    if (t.matrixAutoUpdate) t.updateMatrix();
    rt.dispose(); q.geometry.dispose(); q.material.dispose();
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d'), data = cx.createImageData(w, h);
    for (let y = 0; y < h; y++) data.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    cx.putImageData(data, 0, 0);
    const name = 'tex' + id + '.png';
    await up(name, await new Promise(r => cv.toBlob(r, 'image/png')));
    textures.push({ name, srgb, w, h });
    return id;
  }
  const texRef = async t => t ? { id: await texOut(t), m: Array.from(t.matrix.elements) } : null;
  async function matOut(m) {
    if (mats.has(m)) return mats.get(m);
    const u = m.userData || {};
    const out = {
      name: m.name, role: u.role || null, detail: (u.detail && u.detail.key) || null, glass: u.day !== undefined,
      // the snowed ground; the winter layer's own snow is marked from its meshes' parts below
      snow: u.role === 'lawn' || u.role === 'outside', dust: false,
      mean: (m.map && u.mean) || null,
      color: m.color ? m.color.toArray() : [1, 1, 1], rough: m.roughness ?? 1, metal: m.metalness ?? 0,
      opacity: m.opacity, transparent: m.transparent, alphaTest: m.alphaTest, side: m.side, vc: !!m.vertexColors,
      emissive: m.emissive ? m.emissive.toArray() : [0, 0, 0], emI: m.emissiveIntensity ?? 1, normalScale: m.normalScale ? m.normalScale.toArray() : [1, 1],
      map: await texRef(m.map), normalMap: await texRef(m.normalMap), roughnessMap: await texRef(m.roughnessMap), alphaMap: await texRef(m.alphaMap)
    };
    const id = materials.length;
    mats.set(m, id);
    materials.push(out);
    return id;
  }
  const LIT = ['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshLambertMaterial'];
  const SNOW = ['roof-snow', 'garage-snow', 'cap', 'dust'];
  const list = [];
  H.scene.updateMatrixWorld(true);
  H.scene.traverseVisible(o => { if (o.isMesh && [].concat(o.material).every(m => LIT.includes(m.type))) list.push(o); });
  for (const o of list) {
    const ms = [].concat(o.material), g = o.geometry, a = g.attributes;
    const e = { mats: [], groups: g.groups.map(x => [x.start, x.count, x.materialIndex]), n: a.position.count };
    for (const m of ms) e.mats.push(await matOut(m));
    const part = o.userData.part;
    if (SNOW.includes(part)) e.mats.forEach(i => { materials[i].snow = true; materials[i].dust ||= part === 'dust'; });
    e.pos = push(flat(a.position, 3));
    if (a.normal) e.nrm = push(flat(a.normal, 3));
    if (a.uv) e.uv = push(flat(a.uv, 2));
    if (a.color) { e.colN = a.color.itemSize; e.col = push(flat(a.color, a.color.itemSize)); }
    if (g.index) { e.idxN = g.index.count; e.idx = push(Uint32Array.from(g.index.array)); }
    if (o.isInstancedMesh) {
      const mm = new T.Matrix4(), arr = new Float32Array(o.count * 16);
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, mm); mm.premultiply(o.matrixWorld); arr.set(mm.elements, i * 16); }
      e.inst = push(arr); e.instN = o.count;
      if (o.instanceColor) e.icol = push(o.instanceColor.array.slice(0, o.count * 3));
    } else e.matrix = Array.from(o.matrixWorld.elements);
    meshes.push(e);
  }
  await up('scene.bin', new Blob(chunks));
  H.camera.updateMatrixWorld();
  const scene = { meshes, materials, textures, camera: { fov: H.camera.fov, aspect: H.camera.aspect, matrix: Array.from(H.camera.matrixWorld.elements) }, home: view.homeCamera() };
  await up('scene.json', JSON.stringify(scene));
  // the LEDs as the winter layer draws them, and every outdoor luminaire's halo, which by day is
  // hidden itself but stands in a shown layer
  const v = new T.Vector3(), lights = { leds: [], lamps: [] };
  const shown = o => { for (let q = o.parent; q; q = q.parent) if (!q.visible) return false; return true; };
  H.scene.traverse(o => {
    const part = o.userData.part;
    if (o.isPoints && o.visible && shown(o) && ['icicles', 'leds', 'tree-leds'].includes(part)) {
      const pa = o.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); lights.leds.push(+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)); }
    } else if (o.isSprite && part === 'halo' && shown(o)) {
      o.getWorldPosition(v);
      lights.lamps.push({ p: v.toArray().map(x => +x.toFixed(3)), s: o.scale.x });
    }
  });
  await up('lights.json', JSON.stringify(lights));
  return { meshes: meshes.length, materials: materials.length, textures: textures.length, bytes: off, leds: lights.leds.length / 3, lamps: lights.lamps.length };
})()`;

function serve(root, out) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (req.method === 'POST' && url.startsWith('/up/')) {
      const [token, car, name, ...rest] = url.slice(4).split('/');
      if (token !== TOKEN || rest.length || !CARS.includes(car) || !/^\w[\w.-]*$/.test(name || '')) { res.writeHead(400).end(); return; }
      mkdirSync(join(out, car), { recursive: true });
      req.pipe(createWriteStream(join(out, car, name)))
        .on('finish', () => res.writeHead(200).end('ok'))
        .on('error', e => { console.error('house3d-stills-export: upload', name, e.message); res.writeHead(500).end(); });
      return;
    }
    if (url === '/stills.html') { res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE); return; }
    const file = normalize(join(root, url));
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

async function devtools(port, failed) {
  for (let i = 0; i < 100; i++) {
    if (failed()) throw new Error(`Chrome did not start (${failed().message}); set CHROME to its binary`);
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('Chrome did not open its DevTools port');
}

async function main(argv) {
  const arg = name => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1]; };
  const [root, out] = argv, [w, h] = (arg('--size') || '').split('x').map(Number), [lat, lon] = (arg('--place') || '').split(',').map(Number);
  if (!root || !out || ![w, h, lat, lon].every(Number.isFinite)) {
    console.error('usage: house3d-stills-export.mjs VIEWDIR OUT --size WxH --place LAT,LON');
    process.exit(2);
  }
  const chromePath = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const server = await serve(resolve(root), out), port = 9400 + Math.floor(Math.random() * 500);
  const profile = mkdtempSync(join(tmpdir(), 'house3d-stills-chrome-'));
  const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
  let chromeFailed = null, ws = null;
  chrome.on('error', e => { chromeFailed = e; });
  try {
    ws = new WebSocket(await devtools(port, () => chromeFailed));
    await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
    let id = 0;
    const pending = new Map(), errors = [];
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id) { pending.get(m.id)(m); pending.delete(m.id); }
      else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    });
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const run = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.error || r.result.exceptionDetails) throw new Error(JSON.stringify(r.error || r.result.exceptionDetails.exception?.description || r.result.exceptionDetails));
      return r.result.result.value;
    };
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/stills.html` });
    for (let i = 0; i < 100 && (await run('document.readyState')) !== 'complete'; i++) await sleep(100);
    const alt = await run(MOUNT.replace('__LAT__', lat).replace('__LON__', lon));
    console.log(`house3d-stills-export: mounted at ${w}x${h}, export sun ${alt == null ? 'fixed' : alt.toFixed(1) + ' deg'}`);
    for (const car of CARS) {
      await run(`window.__stills.setCar('${car}')`);
      const busy = await run('window.__stills.view.liveBusy()');
      if (busy) throw new Error(`something live shows with the car ${car}`);
      console.log(`house3d-stills-export: ${car}`, JSON.stringify(await run(EXPORT(car))));
    }
    if (errors.length) console.error('house3d-stills-export: page errors:', errors.join('\n'));
  } finally {
    if (ws) ws.close();
    chrome.kill();
    server.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

await main(process.argv.slice(2));
