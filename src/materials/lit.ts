// The lit themes' shared machinery: material classes dressed as `MeshStandardNodeMaterial`s, one
// cached per (class, band, finish key) for each fade, opaque at rest and `transparent` only while
// a band fades (the assembler flips it); glass, sheer and the floor's shade are permanently
// transparent. A role is told apart from its class-mates by the vertex colour the assembler
// writes, so the material reads `vertexColor` and the pattern multiplies it.
import { Color, DoubleSide, type Side } from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, LineBasicNodeMaterial, type Material, type Node } from 'three/webgpu';
import { uv, vec4 } from 'three/tsl';
import type { CompileOptions, Finish, MaterialRole } from '../compiler/index.js';
import { litClassOf } from './classes.js';
import { OPACITY, roleColor, sheenOf } from './finishes.js';
import { patternFor, type Pattern } from './tsl/index.js';
import type { Fade, Theme } from './theme.js';

/** The cladding and roof depend on the model's pattern; every other class has one look. */
export function finishKey(cls: string, finish: Finish): string {
  if (cls === 'cladding') return JSON.stringify(finish.cladding);
  if (cls === 'roof') return finish.roof.pattern;
  return '';
}

const SIDE: Record<string, Side> = { glass: DoubleSide, sheer: DoubleSide };

export interface LitOptions {
  /** Kinds the theme draws as models (a slot each); none for Päris. */
  replace?: readonly string[];
  /** A pattern for a class that the theme dresses itself (Foto's photographs); else the procedural one. */
  pattern?: (cls: string, finish: Finish) => Pattern | null;
}

export class LitTheme implements Theme {
  readonly opaqueAtRest = true;
  readonly compile: CompileOptions;
  private readonly caches = new WeakMap<Fade, Map<string, Material>>();
  protected readonly made = new Set<Material>();

  constructor(private readonly opts: LitOptions = {}) {
    this.compile = { classOf: litClassOf, decor: true, edges: false, ...(opts.replace && { replace: opts.replace }) };
  }

  protected cacheOf(fade: Fade): Map<string, Material> {
    let c = this.caches.get(fade);
    if (!c) this.caches.set(fade, (c = new Map<string, Material>()));
    return c;
  }

  materialKey(cls: string, band: number, finish: Finish): string {
    return `${cls}|${band}|${finishKey(cls, finish)}`;
  }
  edgeKey(band: number): string {
    return `edge|${band}`;
  }
  roleColor(role: MaterialRole, finish: Finish): Color {
    return roleColor(role, finish);
  }

  material(cls: string, band: number, fade: Fade, finish: Finish): Material {
    const key = this.materialKey(cls, band, finish), cache = this.cacheOf(fade);
    let m = cache.get(key);
    if (!m) {
      m = this.build(cls, fade, finish);
      cache.set(key, m);
      this.made.add(m);
    }
    return m;
  }

  /** The floor's soft shade along the walls: black, translucent, darkest at the wall (the plane's v = 0). */
  private shade(fade: Fade): Material {
    const m = new MeshBasicNodeMaterial({ color: new Color(0x000000), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const v = uv().y.oneMinus();
    m.opacityNode = fade.mul(OPACITY.shade!).mul(v.mul(v));
    m.userData.alwaysTransparent = true;
    return m;
  }

  protected build(cls: string, fade: Fade, finish: Finish): Material {
    const base = cls.split(':')[0]!;
    if (base === 'shade') return this.shade(fade);
    const { roughness, metalness } = sheenOf(cls, finish);
    const m = new MeshStandardNodeMaterial({ roughness, metalness, side: SIDE[base] ?? 0 });
    m.vertexColors = true;
    const pattern = (this.opts.pattern ?? patternFor)(base, finish);
    if (pattern?.color) m.colorNode = vec4(pattern.color, 1);
    if (pattern?.normal) m.normalNode = pattern.normal;
    const opacity = OPACITY[base];
    if (opacity !== undefined || pattern?.alpha || pattern?.transparent) {
      m.transparent = true;
      m.userData.alwaysTransparent = true;
      if (base === 'sheer') {
        m.depthWrite = false;
        m.forceSinglePass = true;
      }
      let o: Node<'float'> = fade.mul(opacity ?? 1);
      if (pattern?.alpha) o = o.mul(pattern.alpha);
      m.opacityNode = o;
    } else {
      m.opacityNode = fade;
    }
    return m;
  }

  edgeMaterial(_band: number, fade: Fade): Material {
    // a lit theme asks for no edge batches; this is for a caller that outlines anyway
    const m = new LineBasicNodeMaterial({ transparent: true });
    m.opacityNode = fade.mul(0.5);
    this.made.add(m);
    return m;
  }

  dispose(): void {
    this.made.forEach((m) => m.dispose());
    this.made.clear();
  }
}
