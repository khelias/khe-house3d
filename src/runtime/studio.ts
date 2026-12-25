// The studio stage's light and floor (v1 house3d.js studioStage): the house on its base before a floor and backdrop of one colour,
// lit by soft boxes, a key with a wide penumbra and a fill. The sun's clock never moves it. The base is the compiler's
// (build/studio.ts); this is what the runtime adds. It stands in for the garden's rig and has its shape.
import { Box3, Color, DirectionalLight, DoubleSide, HemisphereLight, Mesh, NeutralToneMapping, PlaneGeometry, Scene, Vector3, BackSide, SphereGeometry } from 'three';
import { MeshBasicNodeMaterial, PMREMGenerator, ShadowNodeMaterial, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { STUDIO_BASE, type CompiledScene } from '../compiler/index.js';
import type { HomeBox } from './frame.js';
import type { Rig } from './rig.js';

/** The studio's colours (the engine's, not a house's), its light and its soft boxes, as v1 calibrated them on the test house. */
const STUDIO = {
  backdrop: '#e7e3db', light: '#fffaf4',
  exposure: 1.1, env: 0.75, hemi: 0.35, key: 2.2, fill: 0.3, keyDir: [0.5, 0.6, -0.6] as const, fillDir: [-0.7, 0.45, -0.4] as const, penumbra: 10, floorShadow: 0.25,
  // [x, y, z, size] in the environment's own unit sphere
  softBoxes: [[-6, 7, -5, 6], [7, 5, -3, 4], [0, 9, 4, 7]] as const,
} as const;

export interface StudioRig extends Rig {
  /** What the home view frames: the whole base, a carport on it included, from the ground to the top. */
  readonly homeFrame: HomeBox;
}

/** The rig of a studio scene: the compiler's `studio` box is required. */
export function createStudioRig(renderer: WebGPURenderer, scene: Scene, compiled: CompiledScene, shadowMap = 2048): StudioRig {
  if (!compiled.studio) throw new Error('the studio stage needs a scene compiled with stage: studio');
  const [x0, z0, x1, z1, top] = compiled.studio, { margin: m, depth: d, under } = STUDIO_BASE;
  const backdrop = new Color(STUDIO.backdrop), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = STUDIO.exposure;
  renderer.shadowMap.enabled = true;
  scene.background = backdrop;
  scene.fog = null;

  // the floor is the backdrop's colour unlit, so it meets the background with no horizon, and a shadow catcher over it takes the key's shadow past the base
  const h = 300 * Math.max(1, Math.hypot(x1 - x0, z1 - z0) / 10);
  const plane = new PlaneGeometry(2 * h, 2 * h);
  const floorMat = new MeshBasicNodeMaterial({ color: backdrop });
  floorMat.toneMapped = false;
  const catcherMat = new ShadowNodeMaterial();
  catcherMat.opacity = STUDIO.floorShadow;
  catcherMat.transparent = true;
  const floor = new Mesh(plane, floorMat), catcher = new Mesh(plane, catcherMat);
  [floor, catcher].forEach((o, i) => {
    o.rotation.x = -Math.PI / 2;
    o.position.set(cx, -d - under + i * 0.002, cz);
  });
  catcher.receiveShadow = true;

  const hemi = new HemisphereLight(0xcfe0f0, backdrop, STUDIO.hemi);
  const sun = new DirectionalLight(STUDIO.light, STUDIO.key), fill = new DirectionalLight(STUDIO.light, STUDIO.fill);
  fill.position.set(...STUDIO.fillDir);
  sun.castShadow = true;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = STUDIO.penumbra;
  sun.shadow.mapSize.set(shadowMap, shadowMap);
  // the shadow camera holds the base and where the house's shadow falls past it on the floor
  const k = new Vector3(...STUDIO.keyDir).normalize(), run = (top + d) / k.y;
  const sx = -k.x * run, sz = -k.z * run;
  const box = new Box3(new Vector3(Math.min(x0, x0 + sx) - m, -d, Math.min(z0, z0 + sz) - m), new Vector3(Math.max(x1, x1 + sx) + m, top + 0.5, Math.max(z1, z1 + sz) + m));
  const centre = box.getCenter(new Vector3()), radius = box.getSize(new Vector3()).length() / 2;
  sun.position.copy(centre).addScaledVector(k, radius * 2);
  sun.target.position.copy(centre);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.1, far: radius * 5 });
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(floor, catcher, hemi, sun, sun.target, fill);

  // the soft boxes round the studio: bright planes inside a grey sphere, as the environment
  const pmrem = new PMREMGenerator(renderer);
  const env = new Scene(), bright = new MeshBasicNodeMaterial({ color: new Color(4, 4, 4), side: DoubleSide });
  const dome = new MeshBasicNodeMaterial({ color: new Color('#cfccc6'), side: BackSide }), domeGeo = new SphereGeometry(10, 32, 16);
  env.add(new Mesh(domeGeo, dome));
  const panels = STUDIO.softBoxes.map(([x, y, z, size]) => {
    const g = new PlaneGeometry(size, size), p = new Mesh(g, bright);
    p.position.set(x, y, z);
    p.lookAt(0, 0, 0);
    env.add(p);
    return g;
  });
  const envTarget: RenderTarget = pmrem.fromScene(env, 0.03);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = STUDIO.env;
  [domeGeo, dome, bright, ...panels].forEach((o) => o.dispose());
  pmrem.dispose();

  return {
    sun,
    homeFrame: [x0 - m, z0 - m, x1 + m, z1 + m, top],
    // the sun's clock never moves the studio: always day
    apply: () => 0,
    fitFog: () => undefined,
    setShadowMap(size) {
      if (sun.shadow.mapSize.x === size) return;
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
    dispose() {
      scene.remove(floor, catcher, hemi, sun, sun.target, fill);
      if (scene.environment === envTarget.texture) scene.environment = null;
      envTarget.dispose();
      sun.shadow.map?.dispose();
      plane.dispose();
      floorMat.dispose();
      catcherMat.dispose();
      scene.environmentIntensity = 1;
    },
  };
}
