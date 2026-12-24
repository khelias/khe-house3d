// The stills' input (scripts/house3d-stills.sh runs it): a view folder (model.json, assets/ and the
// page's stills.js) opened in the system Chrome, headless over the DevTools protocol, at the hero's
// size. The page (scripts/house3d-stills-page.js) mounts the model as the HA card's tablet hero
// does and writes its live scene out for each car state into OUT/<car>/ (scene.json, scene.bin,
// tex*.png, lights.json). Chrome is $CHROME, else the macOS app; the readback needs its GPU, so run
// it outside the Bash sandbox.
//
// --with future mounts with the future layer on (the bake's; the stills leave it off). --season is the
// bake's too: any but winter mounts the house without its snow and festive lights.
//
// Usage: node scripts/house3d-stills-export.mjs VIEWDIR OUT --size WxH [--with future] [--season SEASON]
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, createWriteStream } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { CARS } from './house3d-stills-frames.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.ktx2': 'image/ktx2', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.png': 'image/png' };
const PAGE = '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000}#v{position:fixed;inset:0}</style><div id="v"></div>';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// the upload path's secret, so only this run's page writes into OUT
const TOKEN = randomBytes(16).toString('hex');

// mounts the model; runs in the page
const MOUNT = (layers, season) => `(async () => {
  const page = await import('./stills.js');
  const model = await (await fetch('./model.json')).json();
  const viewer = await page.mount(document.getElementById('v'), model, ${JSON.stringify(layers)}, '${season}');
  window.__stills = { page, viewer };
  return viewer.backend;
})()`;

// writes one car state's scene through POSTs; runs in the page
const EXPORT = (car, layers) => `(async () => {
  const { page, viewer } = window.__stills;
  await page.setCar(viewer, '${car}');
  return page.exportScene(viewer, (name, body) => fetch('/up/${TOKEN}/${car}/' + name, { method: 'POST', body }).then(r => { if (!r.ok) throw new Error('upload ' + name); }), ${JSON.stringify(layers)});
})()`;

function serve(root, out) {
  // a connection stays open while the page works: closed after Node's 5 s, the page's next upload could meet it closing
  // ("Failed to fetch"), and a browser does not send a POST again
  const server = http.createServer({ keepAliveTimeout: 0 }, (req, res) => {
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
  const [root, out] = argv, [w, h] = (arg('--size') || '').split('x').map(Number);
  const layers = (arg('--with') || '').split(',').filter(Boolean);
  // the engine knows two seasons, by the leaves; winter has the festive lights, with its snow or without
  const asked = arg('--season') ?? 'winter', season = asked === 'winter' || asked === 'bare' ? 'winter' : 'summer';
  if (!['winter', 'bare', 'spring', 'summer', 'autumn'].includes(asked) || !root || !out || ![w, h].every(Number.isFinite)) {
    console.error('usage: house3d-stills-export.mjs VIEWDIR OUT --size WxH [--with future] [--season SEASON]');
    process.exit(2);
  }
  const chromePath = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const server = await serve(resolve(root), out), port = 9400 + Math.floor(Math.random() * 500);
  const profile = mkdtempSync(join(tmpdir(), 'house3d-stills-chrome-'));
  const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
  let chromeFailed = null, ws = null;
  chrome.on('error', e => { chromeFailed = e; });
  const exited = new Promise(r => chrome.on('exit', r));
  const errors = [];
  try {
    ws = new WebSocket(await devtools(port, () => chromeFailed));
    await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
    let id = 0;
    const pending = new Map();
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
    console.log(`house3d-stills-export: mounted at ${w}x${h} on ${await run(MOUNT(layers, season))}`);
    for (const car of CARS) console.log(`house3d-stills-export: ${car}`, JSON.stringify(await run(EXPORT(car, layers))));
  } finally {
    if (errors.length) console.error('house3d-stills-export: page errors:', errors.join('\n'));
    if (ws) ws.close();
    chrome.kill();
    server.close();
    // Chrome writes into its profile until it has gone
    await Promise.race([exited, sleep(5000)]);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

await main(process.argv.slice(2));
