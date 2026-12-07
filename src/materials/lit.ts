// The lit themes' shared machinery: material classes dressed as `MeshStandardNodeMaterial`s, one
// cached per (class, band, finish key) for each fade, opaque at rest and `transparent` only while
// a band fades (the assembler flips it); glass, sheer and the floor's shade are permanently
// transparent. A role is told apart from its class-mates by the vertex colour the assembler
// writes, so the material reads `vertexColor` and the pattern multiplies it.
import { AdditiveBlending, Color, DoubleSide, type Side } from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, LineBasicNodeMaterial, type Material, type Node } from 'three/webgpu';
import { attribute, float, mix, smoothstep, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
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
  /** The night's grade, 0 by day to 1 at night: the glows and pools of light come up with it (the viewer drives it). */
  readonly night = uniform(0);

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
      if (m instanceof MeshStandardNodeMaterial) this.applyFinal(cls, m);
      cache.set(key, m);
      this.made.add(m);
    }
    return m;
  }

  /** Multiplies the final colour by the per-vertex night factor after any theme pattern or Foto photograph. */
  protected applyFinal(_cls: string, m: MeshStandardNodeMaterial): void {
    const factor = mix(float(1), attribute('night', 'float'), this.night);
    const base = m.colorNode ? (m.colorNode as Node<'vec4'>).rgb : vec3(1);
    m.colorNode = vec4(base.mul(factor), 1);
  }

  /** The floor's soft shade along the walls: black, translucent, darkest at the wall (the plane's v = 0). */
  private shade(fade: Fade): Material {
    const m = new MeshBasicNodeMaterial({ color: new Color(0x000000), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const v = uv().y.oneMinus();
    m.opacityNode = fade.mul(OPACITY.shade!).mul(v.mul(v));
    m.userData.alwaysTransparent = true;
    return m;
  }

  /**
   * An emissive night light, drawn additively so a dimmer vertex colour is a fainter light: opaque in the middle of its uv
   * and fading to nothing at the plane's edge (a bulb or an LED has its uv at the middle, so is full). Unlit, transparent,
   * it shows only as the night grade rises.
   */
  private glow(fade: Fade): Material {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    m.vertexColors = true;
    m.userData.alwaysTransparent = true;
    const edge = float(1).sub(smoothstep(0.25, 0.5, uv().sub(vec2(0.5, 0.5)).length()));
    m.opacityNode = fade.mul(this.night).mul(edge);
    return m;
  }

  protected build(cls: string, fade: Fade, finish: Finish): Material {
    const base = cls.split(':')[0]!;
    if (base === 'shade') return this.shade(fade);
    if (base === 'glow') return this.glow(fade);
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
