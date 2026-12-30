// The baked theme's rig: no light at all, since the light is in the pictures. The clock still tells day from night, and
// the page round the house takes the baked floor's far colour. It stands in for the garden's rig and has its shape.
import { DirectionalLight, NoToneMapping, type Scene } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { realLight } from '../core/index.js';
import type { BakedTheme } from '../materials/index.js';
import type { Rig } from './rig.js';

/** Where a winter day starts to turn to night, in degrees of the sun's altitude: at 59 north a December noon is about 7. */
const WINTER_DUSK = 3;

/** The baked pictures' night grade, 0 by day to 1 from the horizon down: the garden's, but in winter day holds until the sun is at WINTER_DUSK. */
export function bakedNight(altitude: number, winter: boolean): number {
  return winter ? Math.min(1, Math.max(0, 1 - altitude / WINTER_DUSK)) : realLight(altitude).night;
}

export function createBakedRig(renderer: WebGPURenderer, scene: Scene, theme: BakedTheme, top: number): Rig {
  const [x0, x1, z0, z1] = theme.head.plinth;
  // the pictures hold the colours as they are to be seen
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = false;
  scene.fog = null;
  return {
    sun: new DirectionalLight(),
    // the whole plinth, up to the house's top
    homeFrame: [x0, z0, x1, z1, top],
    apply(altitude, look = {}) {
      const night = bakedNight(altitude, !!look.winter);
      theme.night.value = night;
      scene.background = theme.backdrop(night);
      return night;
    },
    fitFog: () => undefined,
    setShadowMap: () => undefined,
    dispose() { scene.background = null; },
  };
}
