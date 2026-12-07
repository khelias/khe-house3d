// The picture tests' page (tests/pictures): one fixed frame of a fixture in a theme, drawn once
// in a fixed rig, or one flat tile of a patterned class measured unlit. Not shipped.
// ?fixture=fixture-demo|fixture-model|fixture-twostorey|fixture-storeys &theme=simple|real|photo
// &sun=<altitude degrees, below 0 is night: the moon and the night sky, no real lights on WebGL2> &view=iso|annex (annex: fixture-model's low roofs beside the roof step at x = 31) &fade=0..1 (the top band's)  or  ?tile=<class>&pattern=on|off&theme=real
import {
  AmbientLight, BufferAttribute, BufferGeometry, Box3, Color, DirectionalLight, FloatType, HemisphereLight, Mesh, NoToneMapping,
  OrthographicCamera, PerspectiveCamera, RenderTarget, Scene, Vector3,
} from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { loadModel, realLight } from '../src/core/index.js';
import { compileScene, finishOf, type MaterialRole } from '../src/compiler/index.js';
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

// Fixed rig. Sun: 40 degrees up from azimuth 235 (south-west, as a late-afternoon frame reads best).
const SUN = { altitude: 40, azimuth: 235 };
/** The sky and ground of the hemisphere light, and the background. */
const SKY = 0xcfe0f0, GROUND = 0x8a8478, BACKGROUND = 0xdfe8f0;
/** The camera: azimuth and elevation from the model's centre, field of view in degrees. */
const VIEW = { azimuth: 45, elevation: 32, fov: 40 };
/** Ambient light of intensity I on a matt surface reads albedo * I / PI (three r155+ physical lights, no tone mapping), so I = PI makes it read its albedo; measured on a matt white tile it reads 0.98 of it (the diffuse term shares energy with the specular). */
const AMBIENT = Math.PI;
const TILE_PX = 128;

const rad = (d: number): number => (d * Math.PI) / 180;
const dir = (altitude: number, azimuth: number): Vector3 =>
  new Vector3(Math.cos(rad(altitude)) * Math.sin(rad(azimuth)), Math.sin(rad(altitude)), Math.cos(rad(altitude)) * Math.cos(rad(azimuth)));

async function themeOf(name: string, pattern: boolean, renderer: WebGPURenderer): Promise<Theme> {
  if (name === 'simple') return new SimpleTheme();
  if (name === 'real') return pattern ? new RealTheme() : new LitTheme({ pattern: () => null });
  // `flat=1`: the baked haze for sky and environment instead of the panoramas
  if (name === 'photo') return PhotoTheme.load('/house3d/assets/', { quality: 'high', renderer, flatSky: params.get('flat') === '1' });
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
  if (view !== 'iso' && view !== 'annex') throw new Error(`unknown view ${view}`);
  const theme = await themeOf(params.get('theme') ?? 'simple', true, renderer);
  const compiled = compileScene(loadModel(text), theme.compile);
  const assembled = assembleScene(compiled, theme);
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.add(assembled.root);
  const fade = params.get('fade');
  if (fade !== null) assembled.setBandFade(compiled.bands - 1, Number(fade));

  // frame the lot and house: not the neighbours and the street, nor the batch holding the ground that runs out to the horizon
  const box = new Box3();
  assembled.root.traverse((o) => {
    if (o instanceof Mesh && o.userData.group !== 'surroundings' && !(o.userData.roles as string[] | undefined)?.includes('outside')) box.expandByObject(o);
  });
  const mid = box.getCenter(new Vector3()), radius = box.getSize(new Vector3()).length() / 2;

  const sky = params.get('sky') === 'dusk' ? 'dusk' : 'day', altitude = sky === 'dusk' ? 6 : SUN.altitude;
  const sun = new DirectionalLight(sky === 'dusk' ? 0xffb98a : 0xfff2dd, sky === 'dusk' ? 1.2 : 2.4);
  sun.position.copy(mid).addScaledVector(dir(altitude, SUN.azimuth), radius * 2);
  sun.target.position.copy(mid);
  const night = params.get('sun') !== null ? realLight(Number(params.get('sun'))) : null;
  const lin = (c: readonly number[]): Color => new Color().setRGB(c[0]!, c[1]!, c[2]!);
  if (night && theme instanceof PhotoTheme) theme.night.value = night.night;
  if (night) {
    // the viewer's mapping: realLight's key, scaled to this rig's units, from the moon's direction below the horizon
    const d = night.key.dir ? new Vector3(...night.key.dir).normalize() : dir(Number(params.get('sun')), SUN.azimuth);
    sun.color.copy(lin(night.key.color));
    sun.intensity = night.key.intensity * 0.6;
    sun.position.copy(mid).addScaledVector(d, radius * 2);
  }
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.1, far: radius * 4 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  if (theme instanceof PhotoTheme) {
    // Foto's own sky, environment and haze instead of the rig's hemisphere
    const env = theme.environment(renderer, { sky, sun: dir(altitude, SUN.azimuth).toArray() });
    scene.background = env.background;
    scene.backgroundRotation.y = env.rotation;
    scene.backgroundIntensity = env.backgroundIntensity;
    scene.environment = env.environment;
    scene.environmentRotation.y = env.rotation;
    scene.environmentIntensity = env.environmentIntensity;
    scene.add(theme.backdrop());
  } else {
    const hemi = night ? new HemisphereLight(lin(night.hemi.sky), lin(night.hemi.ground), night.hemi.intensity) : new HemisphereLight(SKY, GROUND, 1.1);
    scene.add(hemi);
    if (night) scene.background = lin(night.horizon).lerp(lin(night.zenith), 0.5);
  }
  renderer.shadowMap.enabled = true;

  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  const camera = new PerspectiveCamera(VIEW.fov, w / h, 0.5, radius * 10);
  const half = Math.min(rad(VIEW.fov) / 2, Math.atan(Math.tan(rad(VIEW.fov) / 2) * (w / h)));
  if (view === 'annex') {
    camera.position.set(27, 8.5, 26.5);
    camera.lookAt(28, 4.1, 19.5);
  } else {
    camera.position.copy(mid).addScaledVector(dir(VIEW.elevation, VIEW.azimuth), (radius / Math.sin(half)) * 1.05);
    camera.lookAt(mid);
  }
  camera.updateMatrixWorld();

  renderer.render(scene, camera);
  await new Promise((r) => requestAnimationFrame(r));
  const { render, memory } = renderer.info;
  window.__stats = { theme: themeStats(compiled, theme), info: { render: { ...render }, memory: { ...memory } } };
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
