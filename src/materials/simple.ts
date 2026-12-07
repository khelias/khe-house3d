// SimpleTheme: the wireframe look (v1's simple palette) on node materials. Every fill is translucent
// at rest with the depth buffer left alone, as v1's: a faint tint of the surface under the outlines.
// A role belongs to a tone (wall, roof, glass, green, furnishing) and a (tone, band) pair is one
// material; every edge batch is one line colour.
import { Color, DoubleSide, FrontSide, type Side } from 'three';
import { LineBasicNodeMaterial, MeshBasicNodeMaterial, type Material } from 'three/webgpu';
import type { CompileOptions, MaterialRole } from '../compiler/index.js';
import type { Fade, Theme } from './theme.js';

type Tone = 'wall' | 'roof' | 'glass' | 'green' | 'furnishing';

// v1 kit.js COLORS and the opacities its simple materials use
const TONES: Record<Tone, { color: string; opacity: number; side: Side }> = {
  wall: { color: '#1b2c5e', opacity: 0.13, side: DoubleSide },
  roof: { color: '#252f6e', opacity: 0.28, side: DoubleSide },
  glass: { color: '#5fd8ff', opacity: 0.06, side: DoubleSide },
  green: { color: '#123b45', opacity: 0.3, side: FrontSide },
  furnishing: { color: '#1b2c5e', opacity: 0.2, side: FrontSide },
};
const LINE = { color: '#6fe3ff', opacity: 0.75 };

const TONE_OF: Record<MaterialRole, Tone> = {
  cladding: 'wall', frame: 'wall', base: 'wall', trim: 'wall', chimney: 'wall', interior: 'wall', door: 'wall', floor: 'wall', tile: 'wall', deck: 'wall', paving: 'wall', fence: 'wall', neighbour: 'wall', road: 'wall', timber: 'wall', sand: 'wall', slide: 'wall', nest: 'wall', pad: 'wall', mat: 'wall', net: 'wall', mesh: 'wall', stone: 'wall', cut: 'wall', skirting: 'wall', snow: 'wall', water: 'wall', splash: 'wall', car: 'wall', shade: 'wall', glow: 'wall',
  roof: 'roof', neighbourRoof: 'roof',
  glass: 'glass', blackGlass: 'glass', screen: 'glass', sheer: 'glass', mirror: 'glass',
  lawn: 'green', outside: 'green', hedge: 'green', crown: 'green', trunk: 'green', bark: 'green', pot: 'green', leaf: 'green', bloom: 'green',
  unit: 'furnishing', linen: 'furnishing', fabric: 'furnishing', oak: 'furnishing', worktop: 'furnishing', cabinet: 'furnishing', furniture: 'furnishing', kitchen: 'furnishing', kitchenTop: 'furnishing', handle: 'furnishing', steel: 'furnishing', rug: 'furnishing', sofa: 'furnishing', anthracite: 'furnishing', white: 'furnishing', sanitary: 'furnishing', stones: 'furnishing', darkOak: 'furnishing', mediumOak: 'furnishing', shell: 'furnishing', canvas: 'furnishing', artA: 'furnishing', artB: 'furnishing', artC: 'furnishing', artD: 'furnishing', brushGround: 'furnishing', brushA: 'furnishing', brushB: 'furnishing', brushC: 'furnishing', brushD: 'furnishing', tubWood: 'furnishing', tubLiner: 'furnishing', rattan: 'furnishing',
};

export class SimpleTheme implements Theme {
  readonly opaqueAtRest = false;
  // Materials read their band's fade uniform, so one cache per fade: another scene gets its own.
  private readonly caches = new WeakMap<Fade, Map<string, Material>>();
  private readonly made = new Set<Material>();
  private cacheOf(fade: Fade): Map<string, Material> {
    let c = this.caches.get(fade);
    if (!c) this.caches.set(fade, (c = new Map<string, Material>()));
    return c;
  }

  /** Decor off, edges on; a class is a tone. */
  readonly compile: CompileOptions = { classOf: (role) => TONE_OF[role], decor: false, edges: true };

  materialKey(cls: string, band: number): string {
    return `${cls}|${band}`;
  }
  edgeKey(band: number): string {
    return `edge|${band}`;
  }
  material(cls: string, band: number, fade: Fade): Material {
    const key = this.materialKey(cls, band), cache = this.cacheOf(fade);
    let m = cache.get(key);
    if (!m) {
      const t = TONES[cls as Tone];
      const mat = new MeshBasicNodeMaterial({ color: new Color(t.color), transparent: true, depthWrite: false, side: t.side });
      mat.opacityNode = fade.mul(t.opacity);
      cache.set(key, (m = mat));
      this.made.add(mat);
    }
    return m;
  }
  edgeMaterial(band: number, fade: Fade): Material {
    const key = this.edgeKey(band), cache = this.cacheOf(fade);
    let m = cache.get(key);
    if (!m) {
      const mat = new LineBasicNodeMaterial({ color: new Color(LINE.color), transparent: true });
      mat.opacityNode = fade.mul(LINE.opacity);
      cache.set(key, (m = mat));
      this.made.add(mat);
    }
    return m;
  }
  dispose(): void {
    this.made.forEach((m) => m.dispose());
    this.made.clear();
  }
}
