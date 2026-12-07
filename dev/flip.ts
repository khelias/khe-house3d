// Laptop-only: what the first opaque-to-fading flip of a band costs a lit theme on a real GPU
// (M2b plan, Step 6). `flip.html?fixture=fixture-demo&gl=1`: frame times (ms, requestAnimationFrame
// deltas) before the flip, on the flip frames and after, per band, on WebGPU or, with gl=1, WebGL2.
import { Box3, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3 } from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { loadModel } from '../src/core/index.js';
import { compileScene } from '../src/compiler/index.js';
import { RealTheme, assembleScene } from '../src/materials/index.js';
import demo from '../tests/house3d/fixture-demo.md?raw';
import storeys from '../tests/house3d/fixture-storeys.md?raw';

const FIXTURES: Record<string, string> = { 'fixture-demo': demo, 'fixture-storeys': storeys };
const params = new URLSearchParams(location.search);
const name = params.get('fixture') ?? 'fixture-demo', gl = params.get('gl') === '1', N = Number(params.get('n') ?? 90);

const renderer = new WebGPURenderer({ antialias: false, forceWebGL: gl });
await renderer.init();
renderer.shadowMap.enabled = true;
renderer.setPixelRatio(1);
renderer.setClearColor(0xbfd4e6);
document.body.prepend(renderer.domElement);
const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';

const scene = new Scene();
const theme = new RealTheme(), compiled = compileScene(loadModel(FIXTURES[name] ?? demo), theme.compile), assembled = assembleScene(compiled, theme);
scene.add(assembled.root, new HemisphereLight(0xdde8f5, 0x8a8f78, 1.2));
const sun = new DirectionalLight(0xfff1dc, 2.4);
sun.position.set(30, 50, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 200 });
scene.add(sun);
const box = new Box3().setFromObject(assembled.root), c = box.getCenter(new Vector3()), size = box.getSize(new Vector3()).length();
const camera = new PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 2000);
camera.position.copy(c).add(new Vector3(0.6, 0.5, 0.8).multiplyScalar(size * 0.55));
camera.lookAt(c);
renderer.setSize(innerWidth, innerHeight);

const frame = (): Promise<number> => new Promise((res) => requestAnimationFrame((t) => { renderer.render(scene, camera); res(t); }));
async function times(n: number, each?: (i: number) => void): Promise<number[]> {
  const out: number[] = [];
  let last = await frame();
  for (let i = 0; i < n; i++) {
    each?.(i);
    const t = await frame();
    out.push(t - last);
    last = t;
  }
  return out;
}
const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
const r1 = (v: number): number => Math.round(v * 10) / 10;

if (params.get('warm') === '1') await assembled.warmFades(() => renderer.compileAsync(scene, camera));
// warm up every pipeline that is not a fade flip
await times(30);
const base = median(await times(N));
const rows: Record<string, { median: number; flip: number; over: number; after: number }> = {};
for (let band = 0; band < compiled.bands; band++) {
  const during = await times(6, (i) => { if (i === 0) assembled.setBandFade(band, 0.5); });
  const flip = Math.max(...during.slice(0, 3));
  assembled.setBandFade(band, 1);
  await times(10);
  const after = median(await times(30));
  rows[`band ${band}`] = { median: r1(base), flip: r1(flip), over: r1(flip - base), after: r1(after) };
}
// every band at once, the first flip of the rest already paid
assembled.setBandFade(0, 1);
const result = { backend, warmed: params.get('warm') === '1', fixture: name, drawCalls: assembled.stats().drawCalls, medianMs: r1(base), threshold: 'flip frame - median > 16 ms costs', rows };
(window as unknown as { __flip: unknown }).__flip = result;
document.getElementById('out')!.textContent = JSON.stringify(result, null, 1);
