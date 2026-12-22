// The light rig every view of a house shares (the viewer, the picture tests, the dev pages): the sun
// (the one shadow caster, the moon below the horizon), a day fill, the hemisphere, the sky as
// image-based light and neutral tone mapping, all from realLight(altitude) as v1 sets them; Foto
// brings its own sky and environment. One place, so what a picture shows is what the viewer shows.
import { BackSide, Color, DataTexture, DirectionalLight, Fog, HemisphereLight, LinearFilter, Mesh, NeutralToneMapping, SphereGeometry, SRGBColorSpace, Scene, Vector3, type Object3D } from 'three';
import { mix, positionGeometry, select, uniform } from 'three/tsl';
import { MeshBasicNodeMaterial, PMREMGenerator, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { realLight } from '../core/index.js';
import { LitTheme, PhotoTheme, type Theme } from '../materials/index.js';
import type { HomeBox } from './frame.js';
import { fotoShares, fotoSky, type Weather } from './sky.js';

/** The sun's azimuth, degrees: south-west, as a late-afternoon frame reads best. */
export const AZIMUTH = 235;
/** The altitudes the picture and dev pages call day and dusk. */
export const SKY_ALT = { day: 40, dusk: 6 } as const;
/** Far fog distance as a multiple of the lot's farthest corner distance (v1 LOT_FOG). */
export const LOT_FOG = 1.5;
/** A lit style's sky texture: rows from horizon (below SKY_HORIZON) to zenith (v1 SKY_PX, SKY_HORIZON). */
const SKY_PX = 128, SKY_HORIZON = 0.25;

const rad = (d: number): number => (d * Math.PI) / 180;
/** The unit vector towards the sun at an altitude (degrees), in model axes. */
export const sunVector = (alt: number): Vector3 => new Vector3(Math.cos(rad(alt)) * Math.sin(rad(AZIMUTH)), Math.sin(rad(alt)), Math.cos(rad(alt)) * Math.cos(rad(AZIMUTH)));
const linear = (c: readonly number[]): Color => new Color().setRGB(c[0] as number, c[1] as number, c[2] as number);

/** Fog near/far distances for a lit style: clear across the lot, fading out to LOT_FOG times that distance (v1 fitFog). */
export function fitFog(
  cameraPosition: { readonly x: number; readonly y: number; readonly z: number } | readonly [number, number, number],
  lotBox: readonly [number, number, number, number],
): { near: number; far: number } {
  const [x0, z0, x1, z1] = lotBox;
  const [cx, cy, cz] = 'x' in cameraPosition ? [cameraPosition.x, cameraPosition.y, cameraPosition.z] : cameraPosition;
  let near = 0;
  for (const x of [x0, x1]) for (const z of [z0, z1]) near = Math.max(near, Math.hypot(cx - x, cy, cz - z));
  return { near, far: near * LOT_FOG };
}

/**
 * Fog near/far distances for Simple (v1 fitFog): from just short of the orbit target, never nearer than from the home view (fixed to
 * the home distance, a zoom-out sank the house into it), out to 2.2 times that.
 */
function fitSimpleFog(cameraPosition: { readonly x: number; readonly y: number; readonly z: number }, target: { readonly x: number; readonly y: number; readonly z: number }, home: number): { near: number; far: number } {
  const d = Math.max(home, Math.hypot(cameraPosition.x - target.x, cameraPosition.y - target.y, cameraPosition.z - target.z));
  return { near: d * 0.95, far: d * 2.2 };
}

/** Simple's backdrop, which its fog fades to. */
const SIMPLE_BG = 0x070d24;

export interface RigOptions {
  theme: Theme;
  /** The shadow box: the centre of the lot and its radius, metres. */
  mid: Vector3;
  radius: number;
  /** Lot footprint [x0, z0, x1, z1] for lit fog distances; falls back to mid +/- radius. */
  lotBox?: readonly [number, number, number, number];
  shadowMap?: number;
  /** A renderer-less scene (a test) leaves the tone mapping alone. */
  toneMapping?: boolean;
}

export interface Rig {
  /**
   * Sets the light for a sun altitude in degrees; returns the night grade, 0 by day to 1 at night. Foto's sky
   * follows the season (winter: the dusk at 0 degrees, the overcast sky above it) and the weather (null: the season's);
   * Päris and Simple ignore both.
   */
  apply(altitude: number, look?: { winter?: boolean; weather?: Weather | null; dir?: readonly [number, number, number] | null }): number;
  /** Refits the fog: a lit style's from the camera position against the lot box, Simple's from the orbit (its target and the home view's distance). */
  fitFog(
    cameraPosition: { readonly x: number; readonly y: number; readonly z: number } | readonly [number, number, number],
    lotBox?: readonly [number, number, number, number],
    orbit?: { readonly target: { readonly x: number; readonly y: number; readonly z: number }; readonly home: number },
  ): void;
  /** The sun's shadow map side; the old map is disposed so the next frame builds the new one. */
  setShadowMap(size: number): void;
  readonly sun: DirectionalLight;
  /** What the home view frames, where that is not the house itself. */
  readonly homeFrame?: HomeBox;
  dispose(): void;
}

export function createRig(renderer: WebGPURenderer, scene: Scene, { theme, mid, radius, lotBox, shadowMap = 2048, toneMapping = true }: RigOptions): Rig {
  const lit = theme instanceof LitTheme;
  const sun = new DirectionalLight(0xfff2dd, 2.4), hemi = new HemisphereLight(0xcfe0f0, 0x8a8478, 1.1), fill = new DirectionalLight(0xffffff, 0);
  sun.castShadow = true;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  sun.shadow.mapSize.set(shadowMap, shadowMap);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.1, far: radius * 5 });
  sun.shadow.camera.updateProjectionMatrix();
  const fog = new Fog(lit ? 0xdfe8f0 : SIMPLE_BG, 34, 78);
  const defaultLot: readonly [number, number, number, number] = lotBox ?? [mid.x - radius, mid.z - radius, mid.x + radius, mid.z + radius];
  const skyTex = lit && !(theme instanceof PhotoTheme) ? new DataTexture(new Uint8Array(SKY_PX * 4), 1, SKY_PX) : null;
  if (skyTex) {
    skyTex.colorSpace = SRGBColorSpace;
    skyTex.magFilter = LinearFilter;
    skyTex.minFilter = LinearFilter;
  }
  if (lit) {
    scene.add(sun, sun.target, hemi, fill);
    scene.fog = fog;
    if (skyTex) {
      scene.background = skyTex;
      scene.backgroundIntensity = 1;
    }
    renderer.shadowMap.enabled = true;
    if (toneMapping) renderer.toneMapping = NeutralToneMapping;
  } else {
    scene.background = new Color(SIMPLE_BG);
  }

  // Paris's sky: a gradient sphere (horizon to zenith, to the ground below) rendered into the environment when it changes
  const sky = { zenith: uniform(new Color()), horizon: uniform(new Color()), ground: uniform(new Color()) };
  const skyScene = new Scene();
  const skyGeo = new SphereGeometry(1, 32, 16);
  const skyMat = new MeshBasicNodeMaterial({ side: BackSide });
  {
    const y = positionGeometry.normalize().y;
    skyMat.colorNode = select(y.greaterThan(0), mix(sky.horizon, sky.zenith, y.max(0).pow(0.6)), mix(sky.horizon, sky.ground, y.negate().mul(4).min(1)));
    skyScene.add(new Mesh(skyGeo, skyMat));
  }
  const px = new Color();
  function paintSky(horizon: Color, zenith: Color): void {
    if (!skyTex) return;
    const d = skyTex.image.data as Uint8Array;
    for (let j = 0; j < SKY_PX; j++) {
      const t = Math.min(1, Math.max(0, (j / (SKY_PX - 1) - SKY_HORIZON) / (1 - SKY_HORIZON)));
      px.copy(horizon).lerp(zenith, Math.pow(t, 0.8)).convertLinearToSRGB();
      d.set([Math.round(px.r * 255), Math.round(px.g * 255), Math.round(px.b * 255), 255], j * 4);
    }
    skyTex.needsUpdate = true;
  }
  let pmrem: PMREMGenerator | null = null, envTarget: RenderTarget | null = null, envKey = '';
  let photoEnv: ReturnType<PhotoTheme['environment']> | null = null, backdrop: Object3D | null = null;

  return {
    sun,
    apply(alt, look = {}) {
      const L = realLight(alt);
      const photoSky = fotoSky(alt, look.winter === true, look.weather), shares = theme instanceof PhotoTheme ? fotoShares(photoSky) : { key: 1, hemi: 1 };
      if (theme instanceof LitTheme) theme.night.value = L.night;
      if (!lit) return L.night;
      const sunDir = look.dir ? new Vector3(...look.dir).normalize() : sunVector(alt), dir = L.key.dir ? new Vector3(...L.key.dir).normalize() : sunDir;
      sun.color.copy(linear(L.key.color));
      sun.intensity = L.key.intensity * shares.key;
      sun.visible = L.key.intensity > 0;
      sun.position.copy(mid).addScaledVector(dir, radius * 2);
      sun.target.position.copy(mid);
      fill.visible = L.fill.intensity > 0;
      fill.intensity = L.fill.intensity;
      fill.color.copy(linear(L.fill.color));
      fill.position.set(...L.fill.dir);
      hemi.color.copy(linear(L.hemi.sky));
      hemi.groundColor.copy(linear(L.hemi.ground));
      hemi.intensity = L.hemi.intensity * shares.hemi;
      if (theme instanceof PhotoTheme) {
        photoEnv?.dispose();
        const e = theme.environment(renderer, { sky: photoSky, sun: sunDir.toArray() });
        photoEnv = e;
        scene.background = e.background;
        scene.backgroundRotation.y = e.rotation;
        scene.backgroundIntensity = e.backgroundIntensity;
        scene.environment = e.environment;
        scene.environmentRotation.y = e.rotation;
        scene.environmentIntensity = e.environmentIntensity;
        fog.color.copy(e.fog);
        if (!backdrop) scene.add((backdrop = theme.backdrop()));
      } else {
        const horizon = linear(L.horizon), zenith = linear(L.zenith);
        fog.color.copy(horizon);
        const key = [...L.zenith, ...L.horizon, ...L.env.zenith, ...L.env.horizon, ...L.env.ground].map((v) => Math.round(v * 40)).join();
        if (key !== envKey) {
          envKey = key;
          paintSky(horizon, zenith);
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
    fitFog(cameraPosition, box, orbit) {
      if (!lit) {
        // Simple fogs only a scene fitted to its orbit (the viewer's), so a page that never passes one draws none
        if (!orbit || !('x' in cameraPosition)) return;
        const { near, far } = fitSimpleFog(cameraPosition, orbit.target, orbit.home);
        fog.near = near;
        fog.far = far;
        scene.fog = fog;
        return;
      }
      const { near, far } = fitFog(cameraPosition, box ?? defaultLot);
      fog.near = near;
      fog.far = far;
    },
    setShadowMap(size) {
      if (sun.shadow.mapSize.x === size) return;
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
    dispose() {
      if (lit) scene.remove(sun, sun.target, hemi, fill);
      if (backdrop) scene.remove(backdrop);
      if (scene.fog === fog) scene.fog = null;
      if ((skyTex && scene.background === skyTex) || (photoEnv && scene.background === photoEnv.background)) scene.background = null;
      if ((envTarget && scene.environment === envTarget.texture) || (photoEnv && scene.environment === photoEnv.environment)) scene.environment = null;
      scene.backgroundRotation.y = 0;
      scene.environmentRotation.y = 0;
      scene.backgroundIntensity = 1;
      scene.environmentIntensity = 1;
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      skyGeo.dispose();
      skyMat.dispose();
      skyTex?.dispose();
      photoEnv?.dispose();
      envTarget?.dispose();
      pmrem?.dispose();
    },
  };
}
