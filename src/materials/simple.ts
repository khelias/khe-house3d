// SimpleTheme: the wireframe look (v1's simple palette) on node materials. Every fill is translucent
// at rest with the depth buffer left alone, as v1's: a faint tint of the surface under the outlines.
// A role belongs to a tone (wall, roof, glass, green, furnishing) and a (tone, band) pair is one
// material; every edge batch is one line colour.
import { Color, DoubleSide, FrontSide, type Side } from 'three';
import { LineBasicNodeMaterial, MeshBasicNodeMaterial, type Material } from 'three/webgpu';
import type { MaterialRole } from '../compiler/types.js';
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

const TONE_OF: Partial<Record<MaterialRole, Tone>> = {
  roof: 'roof', neighbourRoof: 'roof',
  glass: 'glass', sheer: 'glass', blackGlass: 'glass', screen: 'glass', mirror: 'glass',
  lawn: 'green', outside: 'green', hedge: 'green', crown: 'green', leaf: 'green', trunk: 'green', bark: 'green', bloom: 'green', pot: 'green',
  furniture: 'furnishing', linen: 'furnishing', fabric: 'furnishing', oak: 'furnishing', worktop: 'furnishing', cabinet: 'furnishing',
  kitchen: 'furnishing', kitchenTop: 'furnishing', handle: 'furnishing', steel: 'furnishing', rug: 'furnishing', sofa: 'furnishing',
  anthracite: 'furnishing', white: 'furnishing', sanitary: 'furnishing', stones: 'furnishing', darkOak: 'furnishing', mediumOak: 'furnishing',
  shell: 'furnishing', canvas: 'furnishing', artA: 'furnishing', artB: 'furnishing', artC: 'furnishing', artD: 'furnishing',
  brushGround: 'furnishing', brushA: 'furnishing', brushB: 'furnishing', brushC: 'furnishing', brushD: 'furnishing',
  rattan: 'furnishing', unit: 'furnishing', tubLiner: 'furnishing', tubWood: 'furnishing',
};
const toneOf = (role: MaterialRole): Tone => TONE_OF[role] ?? 'wall';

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

  draws(item: { decor: boolean }): boolean {
    return !item.decor;
  }
  materialKey(role: MaterialRole, band: number): string {
    return `${toneOf(role)}|${band}`;
  }
  edgeKey(band: number): string {
    return `edge|${band}`;
  }
  material(role: MaterialRole, band: number, fade: Fade): Material {
    const key = this.materialKey(role, band), cache = this.cacheOf(fade);
    let m = cache.get(key);
    if (!m) {
      const t = TONES[toneOf(role)];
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
