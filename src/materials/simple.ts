// SimpleTheme: the wireframe look (v1's simple palette) on node materials. Every fill is translucent
// at rest with the depth buffer left alone, as v1's: a faint tint of the surface under the outlines.
// A role belongs to a tone (wall, roof, glass, green, furnishing) and a (tone, band) pair is one
// material; every edge batch is one line colour.
import { Color, DoubleSide, FrontSide, Vector4, type Side } from 'three';
import { LineBasicNodeMaterial, MeshBasicNodeMaterial, type Material, type Node } from 'three/webgpu';
import { attribute, float, mix, select, uniformArray, vec3, vec4 } from 'three/tsl';
import type { CompileOptions, MaterialRole } from '../compiler/index.js';
import { MAX_ROOMS } from './lit.js';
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
// v1 building.js simple floor tints: warm #6b4a1c x 0.85, hover #24407f x 0.6, selection #2b5aa0 x 0.7
const SIMPLE_WARM = new Color('#6b4a1c');
const SIMPLE_HOVER = new Color('#24407f');
const SIMPLE_SEL = new Color('#2b5aa0');

const TONE_OF: Record<MaterialRole, Tone> = {
  cladding: 'wall', frame: 'wall', base: 'wall', trim: 'wall', chimney: 'wall', interior: 'wall', door: 'wall', floor: 'wall', tile: 'wall', deck: 'wall', paving: 'wall', fence: 'wall', neighbour: 'wall', road: 'wall', timber: 'wall', sand: 'wall', slide: 'wall', nest: 'wall', pad: 'wall', mat: 'wall', net: 'wall', mesh: 'wall', stone: 'wall', cut: 'wall', skirting: 'wall', snow: 'wall', water: 'wall', tubWater: 'wall', splash: 'wall', car: 'wall', shade: 'wall', glow: 'wall', tubGlow: 'wall', bulbHalo: 'wall', shadeGlow: 'wall', halo: 'wall', beam: 'wall', dust: 'wall', spruce: 'wall', tyre: 'wall', baubleRed: 'wall', baubleGold: 'wall', baubleSilver: 'wall', led: 'wall', wash: 'wall', cable: 'wall', carLamp: 'wall', carLampRear: 'wall', farSnow: 'wall', studioBase: 'wall',
  fanFill: 'glass',
  roof: 'roof', neighbourRoof: 'roof',
  glass: 'glass', blackGlass: 'glass', screen: 'glass', sheer: 'glass', mirror: 'glass',
  lawn: 'green', outside: 'green', hedge: 'green', crown: 'green', crownUnder: 'green', hedgeUnder: 'green', leafCard: 'green', hedgeCard: 'green', hedgeWinter: 'green', bareCard: 'green', birchCard: 'green', tuft: 'green', needleCard: 'green', frondCard: 'green', trunk: 'green', bark: 'green', pot: 'green', leaf: 'green', bloom: 'green',
  unit: 'furnishing', linen: 'furnishing', fabric: 'furnishing', oak: 'furnishing', worktop: 'furnishing', cabinet: 'furnishing', furniture: 'furnishing', kitchen: 'furnishing', kitchenTop: 'furnishing', handle: 'furnishing', steel: 'furnishing', rug: 'furnishing', sofa: 'furnishing', anthracite: 'furnishing', white: 'furnishing', sanitary: 'furnishing', stones: 'furnishing', darkOak: 'furnishing', mediumOak: 'furnishing', shell: 'furnishing', canvas: 'furnishing', artA: 'furnishing', artB: 'furnishing', artC: 'furnishing', artD: 'furnishing', brushGround: 'furnishing', brushA: 'furnishing', brushB: 'furnishing', brushC: 'furnishing', brushD: 'furnishing', tubWood: 'furnishing', tubLiner: 'furnishing', rattan: 'furnishing',
};

export class SimpleTheme implements Theme {
  readonly opaqueAtRest = false;
  readonly roomCap: number;
  readonly roomStates: Vector4[];
  private readonly rooms: ReturnType<typeof uniformArray>;
  // Materials read their band's fade uniform, so one cache per fade: another scene gets its own.
  private readonly caches = new WeakMap<Fade, Map<string, Material>>();
  private readonly made = new Set<Material>();

  constructor(options: { roomCap?: number } = {}) {
    this.roomCap = options.roomCap ?? MAX_ROOMS;
    this.roomStates = Array.from({ length: this.roomCap }, () => new Vector4(0, 0, 0, 0));
    this.rooms = uniformArray(this.roomStates, 'vec4');
  }

  setRoomState(index: number, warm: number, hover: number, selection: number, glow: number): void {
    const slot = this.roomStates[index];
    if (slot) slot.set(warm, hover, selection, glow);
  }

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
      const base = new Color(t.color);
      const mat = new MeshBasicNodeMaterial({ color: base, transparent: true, depthWrite: false, side: t.side });
      if (cls === 'wall') {
        const r = attribute('room', 'float');
        const mask = select(r.greaterThanEqual(-0.5), float(1), float(0));
        const st = this.rooms.element(r.round().max(0).min(this.roomCap - 1).toInt()) as unknown as Node<'vec4'>;
        let col: Node<'vec3'> = vec3(base.r, base.g, base.b);
        col = mix(col, vec3(SIMPLE_WARM.r, SIMPLE_WARM.g, SIMPLE_WARM.b), st.x.mul(mask).mul(0.85));
        col = mix(col, vec3(SIMPLE_HOVER.r, SIMPLE_HOVER.g, SIMPLE_HOVER.b), st.y.mul(mask).mul(0.6));
        col = mix(col, vec3(SIMPLE_SEL.r, SIMPLE_SEL.g, SIMPLE_SEL.b), st.z.mul(mask).mul(0.7));
        mat.colorNode = vec4(col, 1);
      }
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
