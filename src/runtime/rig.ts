// The light rig every view of a house shares (the viewer, the picture tests, the dev pages): the sun
// (the one shadow caster, the moon below the horizon), a day fill, the hemisphere, the sky as
// image-based light and neutral tone mapping, all from realLight(altitude) as v1 sets them; Foto
// brings its own sky and environment. One place, so what a picture shows is what the viewer shows.
import { BackSide, Color, DirectionalLight, HemisphereLight, Mesh, NeutralToneMapping, SphereGeometry, Scene, Vector3, type Object3D } from 'three';
import { mix, positionGeometry, select, uniform } from 'three/tsl';
import { MeshBasicNodeMaterial, PMREMGenerator, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { realLight } from '../core/index.js';
import { LitTheme, PhotoTheme, type Theme } from '../materials/index.js';

/** The sun's azimuth, degrees: south-west, as a late-afternoon frame reads best. */
export const AZIMUTH = 235;
/** The altitudes the picture and dev pages call day and dusk. */
export const SKY_ALT = { day: 40, dusk: 6 } as const;

const rad = (d: number): number => (d * Math.PI) / 180;
/** The unit vector towards the sun at an altitude (degrees), in model axes. */
export const sunVector = (alt: number): Vector3 => new Vector3(Math.cos(rad(alt)) * Math.sin(rad(AZIMUTH)), Math.sin(rad(alt)), Math.cos(rad(alt)) * Math.cos(rad(AZIMUTH)));
const linear = (c: readonly number[]): Color => new Color().setRGB(c[0] as number, c[1] as number, c[2] as number);

export interface RigOptions {
  theme: Theme;
  /** The shadow box: the centre of the lot and its radius, metres. */
  mid: Vector3;
  radius: number;
  shadowMap?: number;
  /** A renderer-less scene (a test) leaves the tone mapping alone. */
  toneMapping?: boolean;
}

export interface Rig {
  /** Sets the light for a sun altitude in degrees; returns the night grade, 0 by day to 1 at night. */
  apply(altitude: number): number;
  /** The sun's shadow map side; the old map is disposed so the next frame builds the new one. */
  setShadowMap(size: number): void;
  readonly sun: DirectionalLight;
  dispose(): void;
}

export function createRig(renderer: WebGPURenderer, scene: Scene, { theme, mid, radius, shadowMap = 2048, toneMapping = true }: RigOptions): Rig {
  const lit = theme instanceof LitTheme;
  const sun = new DirectionalLight(0xfff2dd, 2.4), hemi = new HemisphereLight(0xcfe0f0, 0x8a8478, 1.1), fill = new DirectionalLight(0xffffff, 0);
  sun.castShadow = true;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  sun.shadow.mapSize.set(shadowMap, shadowMap);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.1, far: radius * 5 });
  sun.shadow.camera.updateProjectionMatrix();
  if (lit) {
    scene.add(sun, sun.target, hemi, fill);
    renderer.shadowMap.enabled = true;
    if (toneMapping) renderer.toneMapping = NeutralToneMapping;
  } else scene.background = new Color(0x070d24);

  // Paris's sky: a gradient sphere (horizon to zenith, to the ground below) rendered into the environment when it changes
  const sky = { zenith: uniform(new Color()), horizon: uniform(new Color()), ground: uniform(new Color()) };
  const skyScene = new Scene();
  {
    const m = new MeshBasicNodeMaterial({ side: BackSide }), y = positionGeometry.normalize().y;
    m.colorNode = select(y.greaterThan(0), mix(sky.horizon, sky.zenith, y.max(0).pow(0.6)), mix(sky.horizon, sky.ground, y.negate().mul(4).min(1)));
    skyScene.add(new Mesh(new SphereGeometry(1, 32, 16), m));
  }
  let pmrem: PMREMGenerator | null = null, envTarget: RenderTarget | null = null, envKey = '';
  let photoEnv: { dispose(): void } | null = null, backdrop: Object3D | null = null;

  return {
    sun,
    apply(alt) {
      const L = realLight(alt);
      if (theme instanceof LitTheme) theme.night.value = L.night;
      if (!lit) return L.night;
      const dir = L.key.dir ? new Vector3(...L.key.dir).normalize() : sunVector(alt);
      sun.color.copy(linear(L.key.color));
      sun.intensity = L.key.intensity;
      sun.visible = L.key.intensity > 0;
      sun.position.copy(mid).addScaledVector(dir, radius * 2);
      sun.target.position.copy(mid);
      fill.visible = L.fill.intensity > 0;
      fill.intensity = L.fill.intensity;
      fill.color.copy(linear(L.fill.color));
      fill.position.set(...L.fill.dir);
      hemi.color.copy(linear(L.hemi.sky));
      hemi.groundColor.copy(linear(L.hemi.ground));
      hemi.intensity = L.hemi.intensity;
      if (theme instanceof PhotoTheme) {
        photoEnv?.dispose();
        const e = theme.environment(renderer, { sky: alt >= 8 ? 'day' : 'dusk', sun: dir.toArray() });
        photoEnv = e;
        scene.background = e.background;
        scene.backgroundRotation.y = e.rotation;
        scene.backgroundIntensity = e.backgroundIntensity;
        scene.environment = e.environment;
        scene.environmentRotation.y = e.rotation;
        scene.environmentIntensity = e.environmentIntensity;
        if (!backdrop) scene.add((backdrop = theme.backdrop()));
      } else {
        scene.background = linear(L.horizon).lerp(linear(L.zenith), 0.5);
        const key = [...L.env.zenith, ...L.env.horizon, ...L.env.ground].map((v) => Math.round(v * 40)).join();
        if (key !== envKey) {
          envKey = key;
          sky.zenith.value.copy(linear(L.env.zenith));
          sky.horizon.value.copy(linear(L.env.horizon));
          sky.ground.value.copy(linear(L.env.ground));
          pmrem ??= new PMREMGenerator(renderer);
          envTarget?.dispose();
          envTarget = pmrem.fromScene(skyScene);
          scene.environment = envTarget.texture;
        }
        scene.environmentIntensity = L.env.intensity;
      }
      return L.night;
    },
    setShadowMap(size) {
      if (sun.shadow.mapSize.x === size) return;
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
    dispose() {
      photoEnv?.dispose();
      envTarget?.dispose();
      pmrem?.dispose();
    },
  };
}
