// A laptop-only look at what v2's compiler and SimpleTheme make of a fixture: orbit it, fade each
// lift band, switch the groups, read the counts. Not shipped; `npm run dev:build` bundles it.
import { Box3, PerspectiveCamera, Scene, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { WebGPURenderer } from 'three/webgpu';
import { loadModel } from '../src/core/index.js';
import { compileScene, GROUP_IDS, type CompiledScene } from '../src/compiler/index.js';
import { SimpleTheme, assembleScene, type AssembledScene } from '../src/materials/index.js';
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

function show(name: string): void {
  assembled?.dispose();
  if (assembled) scene.remove(assembled.root);
  const text = FIXTURES[name] ?? demo;
  const theme = new SimpleTheme();
  compiled = compileScene(loadModel(text), theme.compile);
  assembled = assembleScene(compiled, theme);
  scene.add(assembled.root);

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
select.addEventListener('change', () => show(select.value));
show(select.value);

Object.assign(window, { house3d: { get scene() { return assembled; }, camera, controls } });
void renderer.setAnimationLoop(() => {
  controls.update();
  void renderer.render(scene, camera);
});
