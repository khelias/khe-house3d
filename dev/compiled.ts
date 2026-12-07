// A laptop-only look at what v2's compiler and SimpleTheme make of a fixture: orbit it, fade each
// lift band, switch the groups, read the counts. Not shipped; `npm run dev:build` bundles it.
import { Box3, Color, DirectionalLight, HemisphereLight, type Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { WebGPURenderer } from 'three/webgpu';
import { loadModel } from '../src/core/index.js';
import { compileScene, GROUP_IDS, type CompiledScene } from '../src/compiler/index.js';
import { PhotoTheme, RealTheme, SimpleTheme, assembleScene, type AssembledScene, type Theme } from '../src/materials/index.js';
import demo from '../tests/house3d/fixture-demo.md?raw';
import model from '../tests/house3d/fixture-model.md?raw';
import storeys from '../tests/house3d/fixture-storeys.md?raw';
import twostorey from '../tests/house3d/fixture-twostorey.md?raw';

const FIXTURES: Record<string, string> = { 'fixture-demo': demo, 'fixture-model': model, 'fixture-twostorey': twostorey, 'fixture-storeys': storeys };
const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const renderer = new WebGPURenderer({ antialias: true, forceWebGL: !("gpu" in navigator) });
await renderer.init();
el('renderer').textContent = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x070d24);
document.body.prepend(renderer.domElement);

const camera = new PerspectiveCamera(40, 1, 0.5, 2000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const scene = new Scene();

const resize = (): void => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

let assembled: AssembledScene | null = null;
let compiled: CompiledScene | null = null;

// the lit themes' rig: a sun at the sky's altitude and a hemisphere; Foto brings its own sky, environment and backdrop
const SUN = { day: { altitude: 40, color: 0xfff2dd, power: 2.4 }, dusk: { altitude: 6, color: 0xffb98a, power: 1.2 } } as const;
const AZIMUTH = 235;
const rad = (d: number): number => (d * Math.PI) / 180;
const sunDir = (alt: number): Vector3 => new Vector3(Math.cos(rad(alt)) * Math.sin(rad(AZIMUTH)), Math.sin(rad(alt)), Math.cos(rad(alt)) * Math.cos(rad(AZIMUTH)));
const rig = { sun: new DirectionalLight(0xfff2dd, 2.4), sky: new HemisphereLight(0xcfe0f0, 0x8a8478, 1.1) };
rig.sun.castShadow = true;
rig.sun.shadow.mapSize.set(2048, 2048);
rig.sun.shadow.bias = -0.0005;
rig.sun.shadow.normalBias = 0.05;
renderer.shadowMap.enabled = true;

const themeSel = el<HTMLSelectElement>('theme'), skySel = el<HTMLSelectElement>('sky');
let photo: Promise<PhotoTheme> | null = null;
let env: { dispose(): void } | null = null;
let backdrop: Object3D | null = null;
let shows = 0;

const themeOf = async (kind: string): Promise<Theme> => {
  if (kind === 'real') return new RealTheme();
  if (kind === 'photo') return (photo ??= PhotoTheme.load('house3d/assets/', { quality: 'high', renderer }));
  return new SimpleTheme();
};

async function show(name: string): Promise<void> {
  const mine = ++shows, kind = themeSel.value, sky = skySel.value === 'dusk' ? 'dusk' : 'day';
  el('status').textContent = kind === 'photo' ? 'loading Foto ...' : '';
  const theme = await themeOf(kind);
  if (mine !== shows) return;
  assembled?.dispose();
  if (assembled) scene.remove(assembled.root);
  env?.dispose();
  env = null;
  if (backdrop) scene.remove(backdrop);
  backdrop = null;
  scene.remove(rig.sun, rig.sun.target, rig.sky);
  scene.background = new Color(0x070d24);
  scene.environment = null;
  const text = FIXTURES[name] ?? demo;
  compiled = compileScene(loadModel(text), theme.compile);
  assembled = assembleScene(compiled, theme);
  scene.add(assembled.root);
  el('status').textContent = '';

  const groups = el('groups');
  groups.replaceChildren(
    ...GROUP_IDS.filter((g) => compiled?.groups.includes(g)).map((g) => {
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true });
      box.addEventListener('change', () => {
        assembled?.setGroup(g, box.checked);
        stats();
      });
      const label = document.createElement('label');
      label.append(box, g);
      return label;
    }),
  );
  const bands = el('bands');
  bands.replaceChildren(
    ...Array.from({ length: compiled.bands }, (_, b) => {
      const slider = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '1', step: '0.01', value: '1' });
      slider.addEventListener('input', () => {
        assembled?.setBandFade(b, Number(slider.value));
        stats();
      });
      const label = document.createElement('label');
      label.append(`band ${b} `, slider);
      return label;
    }),
  );

  // frame the lot and house, not the neighbours and the street beyond
  const box = new Box3();
  assembled.root.traverse((o) => {
    if (o.userData.group === 'static' && !(o.userData.roles as string[] | undefined)?.includes('outside')) box.expandByObject(o);
  });
  const size = box.getSize(new Vector3()), mid = box.getCenter(new Vector3());
  // a portrait screen needs more distance for the same width
  const r = Math.max(size.x, size.z, size.y) * 1.1 * Math.max(1, 1 / camera.aspect);
  controls.target.copy(mid);
  camera.position.set(mid.x + r * 0.9, mid.y + r * 0.75, mid.z + r * 0.9);
  if (kind !== 'simple') {
    const sun = SUN[sky], radius = size.length() / 2;
    rig.sun.color.set(sun.color);
    rig.sun.intensity = sun.power;
    rig.sun.position.copy(mid).addScaledVector(sunDir(sun.altitude), radius * 2);
    rig.sun.target.position.copy(mid);
    Object.assign(rig.sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.1, far: radius * 4 });
    rig.sun.shadow.camera.updateProjectionMatrix();
    scene.add(rig.sun, rig.sun.target);
    if (theme instanceof PhotoTheme) {
      const sky3 = theme.environment(renderer, { sky, sun: sunDir(sun.altitude).toArray() });
      env = sky3;
      scene.background = sky3.background;
      scene.backgroundRotation.y = sky3.rotation;
      scene.backgroundIntensity = sky3.backgroundIntensity;
      scene.environment = sky3.environment;
      scene.environmentRotation.y = sky3.rotation;
      scene.environmentIntensity = sky3.environmentIntensity;
      backdrop = theme.backdrop();
      scene.add(backdrop);
    } else scene.add(rig.sky);
    camera.far = Math.max(camera.far, radius * 10);
    camera.updateProjectionMatrix();
    // the fading twins are built now, so a band's first fade does not stall a frame
    void assembled.warmFades(() => renderer.compileAsync(scene, camera));
  }
  stats();
}

function stats(): void {
  if (!assembled || !compiled) return;
  const s = assembled.stats(), c = compiled.stats;
  el('stats').textContent =
    `drawn: ${s.drawCalls} draws (${s.fills} fills, ${s.edges} edges), ${s.shadowDraws} shadow, ${s.triangles} tris, ${s.materials} materials\n` +
    `compiled: ${c.fillBatches} fills, ${c.edgeBatches} edges, ${c.triangles} tris, ${compiled.bands} bands, built in ${c.buildMs.toFixed(1)} ms`;
}

const select = el<HTMLSelectElement>('fixture');
select.append(...Object.keys(FIXTURES).map((n) => new Option(n, n)));
select.value = new URLSearchParams(location.search).get('f') ?? 'fixture-demo';
themeSel.append(...[['simple', 'Simple'], ['real', 'Päris'], ['photo', 'Foto']].map(([v, l]) => new Option(l, v)));
skySel.append(...[['day', 'day'], ['dusk', 'dusk']].map(([v, l]) => new Option(l, v)));
const query = new URLSearchParams(location.search);
themeSel.value = query.get('theme') ?? 'real';
skySel.value = query.get('sky') ?? 'day';
const reshow = (): void => void show(select.value);
select.addEventListener('change', reshow);
themeSel.addEventListener('change', reshow);
skySel.addEventListener('change', reshow);
reshow();

Object.assign(window, { house3d: { get scene() { return assembled; }, camera, controls } });
void renderer.setAnimationLoop(() => {
  controls.update();
  void renderer.render(scene, camera);
});
