// The picture tests' page (tests/pictures): one fixed frame of a fixture in a theme, drawn once
// in a fixed rig, or one flat tile of a patterned class measured unlit. Not shipped.
// ?fixture=fixture-demo|fixture-model|fixture-twostorey|fixture-storeys &theme=simple|real|photo &view=iso|annex|edge (edge: a close look along the first deck's long edge, for the tufts) &season=summer|winter (default summer: a picture never reads the clock)
// &sun=<altitude degrees, below 0 is night: the moon and the night sky, no real lights on WebGL2> &view=iso|annex (annex: fixture-model's low roofs beside the roof step at x = 31) &fade=0..1 (the top band's)  or  ?tile=<class>&pattern=on|off&theme=real
// close views at v1's field of view, for a side by side with v1 at the same camera: &view=gable (fixture-demo's east gable wall meeting the roof, from below) |
// eave (fixture-demo's front eave from below) | tub (the hot tub by day); &tub=octagon draws the fixture's tub as an octagon on a deck
import {
  AmbientLight, BufferAttribute, BufferGeometry, Box3, Color, FloatType, Mesh, NoToneMapping,
  OrthographicCamera, PerspectiveCamera, RenderTarget, Scene, Vector3,
} from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { loadModel, modelFrame } from '../src/core/index.js';
import { compileScene, finishOf, type MaterialRole } from '../src/compiler/index.js';
import { CarRig, SKY_ALT, createRig, needsOvercast, type Weather } from '../src/runtime/index.js';
import { bandOfRef, nightGoal } from '../src/runtime/glows.js';
import { LitTheme, PhotoTheme, RealTheme, SimpleTheme, assembleScene, newFade, themeStats, type Theme } from '../src/materials/index.js';
import demo from '../tests/house3d/fixture-demo.md?raw';
import model from '../tests/house3d/fixture-model.md?raw';
import storeys from '../tests/house3d/fixture-storeys.md?raw';
import twostorey from '../tests/house3d/fixture-twostorey.md?raw';

declare global {
  interface Window {
    __ready?: boolean;
    __error?: string;
    __stats?: { theme: unknown; info: { render: object; memory: object } };
    /** Tile mode: mean linear RGB of the tile as drawn. */
    __tileMean?: [number, number, number];
  }
}

const FIXTURES: Record<string, string> = { 'fixture-demo': demo, 'fixture-model': model, 'fixture-twostorey': twostorey, 'fixture-storeys': storeys };
/** A representative role of each tile class (a class shared by several roles takes one of them). */
const TILE_ROLE: Record<string, MaterialRole> = {
  matt: 'white', deck: 'deck', pavers: 'paving', planks: 'floor', tiles: 'tile', splash: 'splash', lawn: 'lawn', road: 'road', staves: 'tubWood', cladding: 'cladding', roof: 'roof',
};
const params = new URLSearchParams(location.search);
/** `weather=clear|overcast`; unset is the season's (winter: overcast, as Foto shows it by default). */
const weather = (): Weather | null => (params.get('weather') === 'clear' || params.get('weather') === 'overcast' ? (params.get('weather') as Weather) : null);

/** The page background of the unlit Simple theme. */
const BACKGROUND = 0xdfe8f0;
/** The camera: azimuth and elevation from the model's centre, field of view in degrees. */
const VIEW = { azimuth: 45, elevation: 32, fov: 40 };
/** Ambient light of intensity I on a matt surface reads albedo * I / PI (three r155+ physical lights, no tone mapping), so I = PI makes it read its albedo; measured on a matt white tile it reads 0.98 of it (the diffuse term shares energy with the specular). */
const AMBIENT = Math.PI;
/** The close views' cameras on fixture-demo, and v1's field of view (house3d.js mount). */
const CLOSE: Record<string, { position: [number, number, number]; target: [number, number, number] }> = {
  gable: { position: [17.0, 2.3, 2.2], target: [16, 4.3, 4.2] },
  eave: { position: [3.2, 1.5, -2.6], target: [4.6, 3.1, 0.2] },
};
const V1_FOV = 38;
const TILE_PX = 128;

const rad = (d: number): number => (d * Math.PI) / 180;
const dir = (altitude: number, azimuth: number): Vector3 =>
  new Vector3(Math.cos(rad(altitude)) * Math.sin(rad(azimuth)), Math.sin(rad(altitude)), Math.cos(rad(altitude)) * Math.cos(rad(azimuth)));

async function themeOf(name: string, pattern: boolean, renderer: WebGPURenderer): Promise<Theme> {
  if (name === 'simple') return new SimpleTheme();
  if (name === 'real') return pattern ? new RealTheme() : new LitTheme({ pattern: () => null });
  // `flat=1`: the baked haze for sky and environment instead of the panoramas
  // the overcast panorama too when this picture's sky is it (`weather=overcast`, or winter's default)
  if (name === 'photo') return PhotoTheme.load('/photo-assets/', { quality: 'high', renderer, flatSky: params.get('flat') === '1', skies: needsOvercast(params.get('season') === 'winter', weather()) ? ['day', 'dusk', 'overcast'] : ['day', 'dusk'] });
  throw new Error(`unknown theme ${name}`);
}

async function tile(renderer: WebGPURenderer, cls: string): Promise<void> {
  const role = TILE_ROLE[cls];
  if (!role) throw new Error(`unknown tile class ${cls}`);
  const theme = (await themeOf(params.get('theme') ?? 'real', params.get('pattern') !== 'off', renderer)) as LitTheme;
  const finish = finishOf(loadModel(model));
  // one 4 m x 4 m horizontal quad, uv in metres, one vertex colour: the role's
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-2, 0, -2, -2, 0, 2, 2, 0, 2, -2, 0, -2, 2, 0, 2, 2, 0, -2]), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(Array.from({ length: 6 }, () => [0, 1, 0]).flat()), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 0, 4, 4, 4, 0, 0, 4, 4, 4, 0]), 2));
  const c = theme.roleColor(role, finish);
  g.setAttribute('color', new BufferAttribute(new Float32Array(Array.from({ length: 6 }, () => [c.r, c.g, c.b]).flat()), 3));
  g.setAttribute('night', new BufferAttribute(new Float32Array(6).fill(1), 1));
  g.setAttribute('room', new BufferAttribute(new Float32Array(6).fill(-1), 1));
  const scene = new Scene();
  scene.add(new Mesh(g, theme.material(cls, 0, newFade(), finish)), new AmbientLight(0xffffff, AMBIENT));
  const camera = new OrthographicCamera(-2, 2, 2, -2, 1, 10);
  camera.position.set(0, 5, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  renderer.toneMapping = NoToneMapping;
  renderer.setSize(TILE_PX, TILE_PX);
  // a float target is linear: its mean is the scene-linear colour, free of the canvas's sRGB encoding
  const target = new RenderTarget(TILE_PX, TILE_PX, { type: FloatType });
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  const px = (await renderer.readRenderTargetPixelsAsync(target, 0, 0, TILE_PX, TILE_PX)) as Float32Array;
  const sum = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) sum[k]! += px[i + k]!;
  const n = px.length / 4;
  window.__tileMean = [sum[0]! / n, sum[1]! / n, sum[2]! / n];
}

async function frame(renderer: WebGPURenderer): Promise<void> {
  const name = params.get('fixture') ?? 'fixture-demo', text = FIXTURES[name];
  if (!text) throw new Error(`unknown fixture ${name}`);
  const view = params.get('view') ?? 'iso';
  if (!['iso', 'annex', 'edge', 'tub', ...Object.keys(CLOSE)].includes(view)) throw new Error(`unknown view ${view}`);
  if (CLOSE[view] && name !== 'fixture-demo') throw new Error(`view=${view} is fixture-demo's`);
  const theme = await themeOf(params.get('theme') ?? 'simple', true, renderer);
  const raw = loadModel(text);
  const outside = params.get('outside');
  const coloured = outside && /^#?[0-9a-f]{6}$/i.test(outside)
    ? { ...raw, look: { ...raw.look, surfaces: { ...raw.look?.surfaces, outside: outside.startsWith('#') ? outside : `#${outside}` } } }
    : raw;
  const house = params.get('tub') === 'octagon' && coloured.future
    ? { ...coloured, future: { ...coloured.future, items: coloured.future.items.map((i) => (i.kind === 'tub' ? { ...i, shape: 'octagon' as const, deck: { size: [4.4, 4.4] as [number, number], offset: [0, 0] as [number, number] } } : i)) } }
    : coloured;
  const compiled = compileScene(house, theme.compile);
  const assembled = assembleScene(compiled, theme);
  const season = params.get('season') === 'winter' ? 'winter' : 'summer';
  assembled.setSeason(season);
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.add(assembled.root);
  const fade = params.get('fade');
  if (fade !== null) assembled.setBandFade(compiled.bands - 1, Number(fade));
  // the layers as the viewer starts them: the camera fans off, the car away unless `car=parked|drive` (drive: `cartime` seconds into the arrival, default 3),
  // the icicles with the roof and the cut walls' caps while the band over the cut is lifted
  assembled.setGroup('fans', params.get('fans') === '1');
  const carMode = params.get('car');
  if (house.car && compiled.movers.some((m) => m.id === 'car')) {
    const carRig = new CarRig(house, compiled, assembled);
    carRig.setLot(modelFrame(house).frame.lotCx, modelFrame(house).frame.lotCz);
    carRig.setCar(carMode === 'drive' ? 'arrive' : carMode === 'parked' ? 'parked' : 'away', false);
    for (let t = 0, until = Number(params.get('cartime') ?? 3); carMode === 'drive' && t < until; t += 0.05) carRig.update(0.05);
  }
  assembled.setGroup('icicles', assembled.fade(compiled.bands - 1).value > 0.99);
  for (let k = 0; k < compiled.bands; k++) assembled.setCuts(k <= 0 ? -1 : Math.min(k, compiled.bands) - 1, assembled.fade(Math.min(k, compiled.bands - 1)).value <= 0.99);

  // frame the lot and house: not the neighbours and the street, nor the batch holding the ground that runs out to the horizon
  const box = new Box3();
  assembled.root.traverse((o) => {
    // (winter's snow batch holds the sheet over the land round the lot, which the frame leaves out like the land itself)
    if (o instanceof Mesh && o.userData.group !== 'surroundings' && !(o.userData.season === 'winter' && (o.userData.roles as string[] | undefined)?.includes('snow')) && !(o.userData.roles as string[] | undefined)?.includes('outside')) box.expandByObject(o);
  });
  const mid = box.getCenter(new Vector3()), radius = box.getSize(new Vector3()).length() / 2;

  // the runtime's own light rig, so a picture shows what the viewer shows (the wireframe keeps the page's light background)
  let rig: ReturnType<typeof createRig> | null = null;
  if (theme instanceof LitTheme) {
    rig = createRig(renderer, scene, { theme, mid, radius, lotBox: modelFrame(house).frame.lotBox });
    const night = rig.apply(params.get('sun') !== null ? Number(params.get('sun')) : params.get('sky') === 'dusk' ? SKY_ALT.dusk : SKY_ALT.day, { winter: season === 'winter', weather: weather() });
    const fixtureNight = new Map((house.fixtures ?? []).map((f) => [f.id, f.night !== false] as const));
    compiled.drivers.forEach((ref, i) => {
      const band = bandOfRef(ref);
      if (ref.startsWith('fixture:') && fixtureNight.get(ref.slice('fixture:'.length)) !== false) theme.setDriver(i, night);
      else if (ref.startsWith('festive:') || ref === 'car:lamp' || ref === 'car:halo' || ref === 'on' || ref === 'pergola') theme.setDriver(i, nightGoal(ref, night));
      else if (band !== null) theme.setDriver(i, night * assembled.fade(band).value);
    });
  }

  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  const v1View = view === 'tub' || !!CLOSE[view];
  const camera = new PerspectiveCamera(v1View ? V1_FOV : VIEW.fov, w / h, v1View || view === 'edge' ? 0.05 : 0.5, radius * 10);
  const half = Math.min(rad(VIEW.fov) / 2, Math.atan(Math.tan(rad(VIEW.fov) / 2) * (w / h)));
  if (view === 'annex') {
    camera.position.set(27, 8.5, 26.5);
    camera.lookAt(28, 4.1, 19.5);
  } else if (CLOSE[view]) {
    const c = CLOSE[view];
    camera.position.set(...c.position);
    camera.lookAt(...c.target);
  } else if (view === 'tub') {
    const tub = house.future?.items.find((i) => i.kind === 'tub');
    if (!tub) throw new Error('view=tub: the fixture has no tub');
    const [x, z] = tub.pos;
    camera.position.set(x + 2.4, 2.3, z + 2.4);
    camera.lookAt(x, 0.5, z);
  } else if (view === 'edge') {
    // 1.4 m out from the longest edge of the first deck that has lawn beside it, 0.7 m up, looking along it
    const deck = house.site?.decks?.[0], ring = deck ? (Array.isArray(deck[0]) ? (deck as [number, number][]) : ([[deck[0], deck[1]], [deck[2], deck[1]], [deck[2], deck[3]], [deck[0], deck[3]]] as [number, number][])) : [[0, 0], [4, 0], [4, 4], [0, 4]] as [number, number][];
    const inside = (x: number, z: number): boolean => ring.reduce((at, [xi, zi], i) => {
      const [xj, zj] = ring[(i + ring.length - 1) % ring.length]!;
      return zi > z !== zj > z && x < xi + ((z - zi) * (xj - xi)) / (zj - zi) ? !at : at;
    }, false);
    // either normal of an edge may face the lawn, whichever way the ring is wound
    const edges = ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]), along = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      return [1, -1].map((k) => ({ len, along, out: [along[1]! * k, -along[0]! * k], mid })).filter((e) => !inside(mid[0]! + e.out[0]! * 0.3, mid[1]! + e.out[1]! * 0.3) && inside(mid[0]! - e.out[0]! * 0.3, mid[1]! - e.out[1]! * 0.3));
    }).sort((x, y) => y.len - x.len);
    if (!edges.length) throw new Error('view=edge: the first deck has no edge with lawn beside it');
    const { along, out, mid } = edges[0]!;
    camera.position.set(mid[0]! + out[0]! * 1.4, 0.7, mid[1]! + out[1]! * 1.4);
    camera.lookAt(mid[0]! + along[0]! * 2.4 + out[0]! * 0.1, 0, mid[1]! + along[1]! * 2.4 + out[1]! * 0.1);
  } else {
    camera.position.copy(mid).addScaledVector(dir(VIEW.elevation, VIEW.azimuth), (radius / Math.sin(half)) * 1.05);
    camera.lookAt(mid);
  }
  camera.updateMatrixWorld();
  rig?.fitFog(camera.position);

  renderer.render(scene, camera);
  await new Promise((r) => requestAnimationFrame(r));
  const { render, memory } = renderer.info;
  window.__stats = { theme: themeStats(compiled, theme, season), info: { render: { ...render }, memory: { ...memory } } };
}

async function main(): Promise<void> {
  const renderer = new WebGPURenderer({ antialias: false, forceWebGL: true });
  await renderer.init();
  renderer.setPixelRatio(1);
  renderer.setClearColor(BACKGROUND);
  document.body.append(renderer.domElement);
  const cls = params.get('tile');
  if (cls) await tile(renderer, cls);
  else await frame(renderer);
  window.__ready = true;
}

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  window.__error = msg;
  document.getElementById('error')!.textContent = msg;
  console.error(msg);
});
