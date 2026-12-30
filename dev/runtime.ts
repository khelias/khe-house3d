// The runtime viewer on a page: theme, storey, sun and night, the layers (Tulevik is `future`), markers,
// the governor's level and frame time. Laptop-only; `npm run dev:build` bundles it.
// For the picture tests: &markers=1 (the sample markers on) &governor=0 (a fixed pixel ratio) &panel=0 (no panel); window.__ready is set at the first idle.
// ?fixture=fixture-demo &weather=clear|overcast (Foto's sky; the season's when unset) &car=away|parked|arrive &snowfall=1 &off=future,car,fans,winter &theme=simple|real|photo|baked (its set in &baked=<folder>, `baked/` beside the page) &season=auto|summer|winter (default auto: by the date) &sun=<degrees> &level=<k|roof> &forcewebgl=1 &nowarm=1 (skip the warm-up compile) &off=future (Tulevik starts off)
// &quality=low (the light tier the HA card gives a phone or tablet) &model=<url> (a model file served beside the page in place of the fixture, for a
// measurement on a real house on the laptop; never commit one)
import { Raycaster, Vector2, type Mesh } from 'three';
import { GPUTimer } from 'three/webgpu';
import { createViewer, type LiveViewer, type SeasonChoice, type ThemeName } from '../src/runtime/index.js';
import yard from '../tests/house3d/baked-yard.md?raw';
import demo from '../tests/house3d/fixture-demo.md?raw';
import model from '../tests/house3d/fixture-model.md?raw';
import storeys from '../tests/house3d/fixture-storeys.md?raw';
import twostorey from '../tests/house3d/fixture-twostorey.md?raw';

const FIXTURES: Record<string, string> = { 'fixture-demo': demo, 'fixture-model': model, 'fixture-twostorey': twostorey, 'fixture-storeys': storeys, 'baked-yard': yard };
const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const query = new URLSearchParams(location.search);

const fixtureSel = el<HTMLSelectElement>('fixture'), themeSel = el<HTMLSelectElement>('theme'), levelSel = el<HTMLSelectElement>('level');
const sunIn = el<HTMLInputElement>('sun'), markers = el<HTMLInputElement>('markers'), seasonSel = el<HTMLSelectElement>('season'), weatherSel = el<HTMLSelectElement>('weather');
fixtureSel.append(...Object.keys(FIXTURES).map((n) => new Option(n, n)));
themeSel.append(...[['simple', 'Simple'], ['real', 'Päris'], ['photo', 'Foto'], ['baked', 'Baked']].map(([v, l]) => new Option(l, v)));
seasonSel.append(...['auto', 'summer', 'winter'].map((n) => new Option(n, n)));
const wantSeason = query.get('season');
weatherSel.append(...[['', 'weather: season'], ['clear', 'clear'], ['overcast', 'overcast']].map(([v, l]) => new Option(l, v)));
weatherSel.value = ['clear', 'overcast'].includes(query.get('weather') ?? '') ? (query.get('weather') as string) : '';
seasonSel.value = wantSeason === 'summer' || wantSeason === 'winter' ? wantSeason : 'auto';
fixtureSel.value = query.get('fixture') ?? 'fixture-demo';
themeSel.value = query.get('theme') ?? 'real';
sunIn.value = query.get('sun') ?? '40';
markers.checked = query.get('markers') === '1';
if (query.get('panel') === '0') el('panel').style.display = 'none';

const modelUrl = query.get('model');
const modelText = modelUrl ? await (await fetch(modelUrl)).text() : null;

const events: string[] = [];
const log = (e: string): void => { events.push(e); };
// onProgress's values and the first frame, in the order they came (tests/pictures/runtime-api.spec.ts), one list per mount
let progress: string[] = [];
let viewer: LiveViewer | null = null, token = 0, stats = 0;

// the picture tests stop at once on __error instead of waiting out their timeout for __ready
function fail(msg: string): void {
  (window as unknown as { __error?: string }).__error = msg;
  el('status').textContent = msg;
}

async function show(): Promise<void> {
  const mine = token + 1; // the token mount() takes: a replaced mount's late throw does not mark the newer one
  try {
    await mount();
  } catch (e) {
    if (mine === token) fail(e instanceof Error ? e.message : String(e));
    throw e;
  }
}

async function mount(): Promise<void> {
  const mine = ++token;
  el('status').textContent = 'loading ...';
  delete (window as unknown as { __error?: string }).__error;
  window.clearInterval(stats);
  viewer?.dispose();
  viewer = null;
  const level = query.get('level');
  const padLights = query.get('lights') ? Number(query.get('lights')) : undefined;
  let mounted = false;
  const order: string[] = (progress = []);
  const v = await createViewer(el('view'), modelText ?? FIXTURES[fixtureSel.value] ?? demo, {
    theme: themeSel.value as ThemeName,
    assets: 'photo-assets/',
    baked: query.get('baked') ?? 'baked/',
    sun: Number(sunIn.value),
    season: seasonSel.value as SeasonChoice,
    ...(weatherSel.value && { weather: weatherSel.value as 'clear' | 'overcast' }),
    forceWebGL: query.get('forcewebgl') === '1',
    ...(query.get('quality') === 'low' && { quality: 'low' as const }),
    warmUp: query.get('nowarm') !== '1',
    governor: query.get('governor') !== '0',
    reduceMotion: query.get('instant') === '1',
    ...(query.has('clustered') && { clustered: query.get('clustered') === '1' }),
    ...(padLights !== undefined && { padLights }),
    onProgress: (d) => order.push(`p:${d}`),
    onFirstFrame: () => order.push('first'),
    onIdle: () => { if (mounted) (window as unknown as { __ready?: boolean }).__ready = true; },
    // the callbacks the browser tests read: tests/pictures/runtime-api.spec.ts
    onRoom: (id) => log(`room:${String(id)}`),
    onMarker: (id) => log(`marker:${id}`),
    onFeature: (id) => log(`feature:${id}`),
    onCar: () => log('car'),
    onMode: (m, k) => log(`mode:${m}:${String(k)}`),
    onHome: (h) => log(`home:${String(h)}`),
    onBusy: (b) => log(`busy:${String(b)}`),
    ...(query.get('legacy') === '1' && { ao: true, bake: 'bake.json' }),
    ...(query.get('stage') === 'studio' && { stage: 'studio' as const }),
    ...(query.get('level') !== null || query.get('mode') === null ? {} : { mode: query.get('mode') as 'roof' | 'open' }),
    off: (query.get('off') ?? '').split(',').filter((x): x is 'future' | 'car' | 'fans' | 'winter' => ['future', 'car', 'fans', 'winter'].includes(x)),
    snowfall: query.get('snowfall') === '1',
    ...(['away', 'parked', 'arrive'].includes(query.get('car') ?? '') && { car: query.get('car') as 'away' | 'parked' | 'arrive' }),
    level: level === null || level === 'roof' ? null : Number(level),
  });
  if (mine !== token) { v.dispose(); return; }
  if (v.failed) { fail('no graphics'); return; }
  viewer = v;
  el('status').textContent = v.backend;
  levelSel.replaceChildren(new Option('roof on', 'roof'), ...Array.from({ length: v.compiled.bands }, (_, k) => new Option(`storey ${k}`, String(k))));
  levelSel.value = v.levels.level === null ? 'roof' : String(v.levels.level);
  const layers = el('layers');
  layers.replaceChildren(...v.layers().map(({ id, on }) => {
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: on });
    box.addEventListener('change', () => v.setLayer(id, box.checked));
    const label = document.createElement('label');
    label.append(box, id === 'future' ? 'future (Tulevik)' : id);
    return label;
  }));
  // the car: out of sight, parked, or driving in through the gate
  for (const state of ['away', 'parked', 'arrive'] as const) {
    const b = Object.assign(document.createElement('button'), { textContent: `car ${state}` });
    b.addEventListener('click', () => v.setCar(state));
    layers.append(b);
  }
  stats = window.setInterval(() => {
    const q = v.quality(), s = v.assembled.stats();
    el('stats').textContent = `${v.season()}: ${s.drawCalls} draws, ${s.shadowDraws} shadow, ${s.triangles} tris, ${s.materials} materials, ${v.lights.lights.length} real lights\n` +
      `quality: ${q.level ? `level ${q.level.index}, pixel ratio ${q.level.pixelRatio}, shadow map ${q.level.shadowMap}, lights ${q.level.lights ? 'on' : 'off'}` : 'fixed'}; median frame ${q.frameMs.toFixed(1)} ms`;
  }, 500);
  setMarkers();
  const select = query.get('select');
  if (select) v.setSelection(select);
  mounted = true;
  v.invalidate();
}

function setMarkers(): void {
  if (!viewer) return;
  if (query.get('door') === '1' || query.get('door') === 'far') {
    // `far`: the door farthest from the camera, behind the house's walls and roof
    const cam = viewer.camera.position;
    const doors = [...viewer.compiled.doors].sort((a, b) => Math.hypot(b.x - cam.x, b.z - cam.z) - Math.hypot(a.x - cam.x, a.z - cam.z));
    const firstDoor = query.get('door') === 'far' ? doors[0] : viewer.compiled.doors[0];
    viewer.setMarkers(firstDoor ? [{ id: 'front-door', icon: 'door', state: 'alert', pos: [firstDoor.x, firstDoor.at[1], firstDoor.z] as const }] : []);
    return;
  }
  const warm = query.get('warm');
  if (warm) {
    const r = (viewer.model.rooms ?? []).find((x) => x.id === warm);
    const rc = r?.rects[0];
    viewer.setMarkers(rc ? [{ id: 'warm-light', room: warm, icon: 'light', state: 'on', level: 1, pos: [(rc[0] + rc[2]) / 2, 2.2, (rc[1] + rc[3]) / 2] as const }] : []);
    return;
  }
  // one marker in the middle of each of the first three house rooms
  const houseRooms = (viewer.model.rooms ?? []).filter((r) => r.floor !== 'paving').map((r) => ({ id: r.id, rect: r.rects[0]! }));
  const states = ['on', 'alert', 'idle'] as const;
  viewer.setMarkers(markers.checked ? houseRooms.slice(0, 3).map((r, i) => ({
    id: `m${i}`, label: r.id, state: states[i] ?? 'idle', pos: [(r.rect[0] + r.rect[2]) / 2, 1.2, (r.rect[1] + r.rect[3]) / 2] as const,
  })) : []);
}

fixtureSel.addEventListener('change', () => void show());
themeSel.addEventListener('change', () => void show());
seasonSel.addEventListener('change', () => viewer?.setSeason(seasonSel.value as SeasonChoice));
weatherSel.addEventListener('change', () => viewer?.setSky(weatherSel.value === '' ? null : (weatherSel.value as 'clear' | 'overcast')));
levelSel.addEventListener('change', () => viewer?.setLevel(levelSel.value === 'roof' ? null : Number(levelSel.value)));
sunIn.addEventListener('input', () => {
  el('sunv').textContent = `${sunIn.value}°`;
  viewer?.setSunAltitude(Number(sunIn.value));
});
markers.addEventListener('change', setMarkers);
el('home').addEventListener('click', () => viewer?.reset());
el('sunv').textContent = `${sunIn.value}°`;
void show();
const median = (xs: readonly number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

// GPUTimer starts/stops WebGL2 TIME_ELAPSED_EXT immediately on begin()/end(), so it must bracket renderer.render() synchronously
function armGpuTimer(v: LiveViewer, timer: GPUTimer): { read: () => Promise<number | null>; disarm: () => void } {
  const { renderer } = v;
  const own = Object.getOwnPropertyDescriptor(renderer, 'render');
  const orig = renderer.render.bind(renderer);
  let pending: Promise<{ delta: number } | null> | null = null;
  let armed = true;
  const disarm = (): void => {
    if (!armed) return;
    armed = false;
    if (own) Object.defineProperty(renderer, 'render', own);
    else delete (renderer as { render?: unknown }).render;
  };
  renderer.render = (scene, camera) => {
    disarm();
    timer.begin();
    try {
      return orig(scene, camera);
    } finally {
      pending = timer.end().catch(() => null);
    }
  };
  return {
    disarm,
    read: async () => {
      disarm();
      const res = await pending;
      return res && Number.isFinite(res.delta) ? res.delta : null;
    },
  };
}

async function measureFrames(count: number, warm = 10): Promise<{ medianRafMs: number | null; medianGpuMs: number | null; rafMs: number[]; gpuMs: number[] }> {
  const v = viewer;
  if (!v) throw new Error('viewer not ready');
  const stepRaf = (): Promise<number> => {
    v.invalidate();
    return new Promise<number>((res) => requestAnimationFrame(res));
  };
  for (let i = 0; i < warm; i++) await stepRaf();
  const rafMs: number[] = [];
  let prev = await stepRaf();
  for (let i = 0; i < count; i++) {
    const at = await stepRaf();
    rafMs.push(at - prev);
    prev = at;
  }
  const timer = new GPUTimer(v.renderer);
  const gpuMs: number[] = [];
  for (let i = 0; i < count; i++) {
    const shot = armGpuTimer(v, timer);
    try {
      await stepRaf();
    } catch (e) {
      shot.disarm();
      throw e;
    }
    const gpu = await shot.read();
    if (gpu !== null && gpu > 0) gpuMs.push(gpu);
  }
  return { medianRafMs: median(rafMs), medianGpuMs: median(gpuMs), rafMs, gpuMs };
}

async function measureNextFrame(action?: () => void): Promise<{ frameMs: number; gpuMs: number | null }> {
  const v = viewer;
  if (!v) throw new Error('viewer not ready');
  const timer = new GPUTimer(v.renderer);
  await new Promise<number>((res) => requestAnimationFrame(res));
  const shot = armGpuTimer(v, timer);
  const t0 = performance.now();
  let frameMs: number;
  try {
    action?.();
    v.invalidate();
    await new Promise<number>((res) => requestAnimationFrame(res));
    frameMs = performance.now() - t0;
  } catch (e) {
    shot.disarm();
    throw e;
  }
  return { frameMs, gpuMs: await shot.read() };
}

// what is under a screen point (CSS px of the view): the compiled batch's class and the hit's height, for the studio comparison
function classAt(x: number, y: number): { cls: string; y: number } | null {
  const v = viewer;
  if (!v) return null;
  const r = v.renderer.domElement.getBoundingClientRect(), ray = new Raycaster();
  ray.setFromCamera(new Vector2((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1), v.camera);
  for (const h of ray.intersectObjects(v.scene.children, true)) {
    const o = h.object as Mesh, cls = o.userData.class as string | undefined;
    if (cls && o.visible && !(o.material as { transparent?: boolean }).transparent) return { cls, y: h.point.y };
  }
  return null;
}

Object.assign(window, { runtime: { classAt, get viewer() { return viewer; }, events, get progress() { return progress; }, measureFrames, measureNextFrame } });
