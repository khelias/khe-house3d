// The lit themes' shared machinery: material classes dressed as `MeshStandardNodeMaterial`s, one
// cached per (class, band, finish key) for each fade, opaque at rest and `transparent` only while
// a band fades (the assembler flips it); glass, sheer and the floor's shade are permanently
// transparent. A role is told apart from its class-mates by the vertex colour the assembler
// writes, so the material reads `vertexColor` and the pattern multiplies it.
import { AdditiveBlending, Color, DoubleSide, Vector4, type Side } from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, LineBasicNodeMaterial, type Material, type Node } from 'three/webgpu';
import { attribute, dFdx, dFdy, float, max, min, mix, remapClamp, select, smoothstep, uniform, uniformArray, uv, vec2, vec3, vec4, vertexColor } from 'three/tsl';
import { ROLES, type CompileOptions, type Finish, type MaterialRole } from '../compiler/index.js';
import { litClassOf } from './classes.js';
import { OPACITY, roleColor, sheenOf } from './finishes.js';
import { patternFor, type Pattern } from './tsl/index.js';
import { sprite } from './tsl/util.js';
import type { Fade, Theme } from './theme.js';

/** Default cap on rooms in the theme's room-tint uniform array (vec4 per room: warm, hover, selection, glow). */
export const MAX_ROOMS = 64;
/** Default cap on glow driver slots (slot 0 is `'night'`, 1+ are fixture and door refs). */
export const MAX_DRIVERS = 64;

// v1 building.js / kit.js room tint and night glow constants for lit styles
const LIT_WARM = new Color('#ffc56e');
const LIT_HOVER = new Color('#6fe3ff');
const LIT_SEL = new Color('#2b5aa0');
const ROOM_GLOW = new Color('#ffb45a');
const FLOOR_GLOW = 0.55;
const GLASS_GLOW = 1.4;
const LIT_GLASS = 0.8;
const FLOOR_CLASSES = new Set(['planks', 'tiles', 'pavers']);
// the festive lights' sprites (v1 winter.js): an LED's alpha is 1 in the middle, 0.9 at 0.35 of its radius and 0 at the edge, and it is
// 0.05 / 0.11 of its night size by day (its driver's 0.35 by day to 1 at night), and 0.11 / 0.45 of its halo's quad; a halo's is 0.9,
// 0.35 at 0.3 and 0, at 0.13 of the LED's colour by night
export const LED_DAY_LEVEL = 0.35;
const LED_DAY_SIZE = 0.05 / 0.11, LED_SIZE = 0.11 / 0.45, HALO_LEVEL = 0.13, LED_CORE = 0.35, LED_CORE_LEVEL = 0.9, HALO_PEAK = 0.9, HALO_CORE = 0.3, HALO_CORE_LEVEL = 0.35;
// v1's car lamp sprite (car.js): 1 in the middle, 0.4 at 0.3 of its radius, 0 at the edge. v1 added every light sprite to the frame
// in sRGB and v2 adds in linear colour, where a faint tail lifts into a wide flat disc, so these gradients are taken toward linear:
// the car's lamp fully (2.2), the wall lamps' halos, pools and cones (v1 lights.js) and the bulbs' halos less (1.7), judged by eye
// against v1's pictures, since v1's light also sat on a lit wall
const LAMP_CORE = 0.3, LAMP_CORE_LEVEL = 0.4, LAMP_GAMMA = 2.2, SOFT_GAMMA = 1.7;
// a light-string bulb's halo sprite (v1 future.js): 1 in the middle, 0.45 at 0.3 of its radius, 0 at the edge
const BULB_CORE = 0.3, BULB_CORE_LEVEL = 0.45;
// v1's hot tub water at night (future.js blueWater): brightest in the middle, a deeper and darker blue towards the walls, as
// shares of the role's colour halfway out and at the wall
const TUB_HALFWAY = [0.32, 0.55, 0.88] as const, TUB_WALL = [0.09, 0.11, 0.35] as const;

/** The festive LEDs as a class of their own, for a theme with a material to spare: a glow that is not held off a surface. */
export const LED_CLASS = 'glow:led';

/** The cladding and roof depend on the model's pattern; every other class has one look. */
export function finishKey(cls: string, finish: Finish): string {
  if (cls === 'cladding') return JSON.stringify(finish.cladding);
  if (cls === 'roof') return finish.roof.pattern;
  return '';
}

// v1 drew the wire fence's plane on both sides too (site.js)
const SIDE: Record<string, Side> = { glass: DoubleSide, sheer: DoubleSide, mesh: DoubleSide };
/** v1's trampoline net, thinner than a curtain; it shares the sheer material, so the role tells them apart. */
const NET_OPACITY = 0.4;

export interface LitOptions {
  /** Kinds the theme draws as models (a slot each); none for Päris. */
  replace?: readonly string[];
  /** A pattern for a class that the theme dresses itself (Foto's photographs); else the procedural one. */
  pattern?: (cls: string, finish: Finish) => Pattern | null;
  /** The class of each role, where the theme splits one further (default: `litClassOf`). */
  classOf?: (role: MaterialRole, finish: Finish) => string;
  /** Fixed capacity of the per-room tint/glow uniform array; defaults to MAX_ROOMS. */
  roomCap?: number;
  /** Fixed capacity of the glow driver uniform array; defaults to MAX_DRIVERS. */
  driverCap?: number;
}

export class LitTheme implements Theme {
  readonly opaqueAtRest = true;
  readonly compile: CompileOptions;
  readonly roomCap: number;
  readonly roomStates: Vector4[];
  protected readonly rooms: ReturnType<typeof uniformArray>;
  readonly driverCap: number;
  readonly driverValues: number[];
  protected readonly drivers: ReturnType<typeof uniformArray>;
  private readonly caches = new WeakMap<Fade, Map<string, Material>>();
  protected readonly made = new Set<Material>();
  /** The night's grade, 0 by day to 1 at night: the glows and pools of light come up with it (the viewer drives it). */
  readonly night = uniform(0);

  constructor(private readonly opts: LitOptions = {}) {
    this.roomCap = opts.roomCap ?? MAX_ROOMS;
    this.roomStates = Array.from({ length: this.roomCap }, () => new Vector4(0, 0, 0, 0));
    this.rooms = uniformArray(this.roomStates, 'vec4');
    this.driverCap = opts.driverCap ?? MAX_DRIVERS;
    this.driverValues = new Array<number>(this.driverCap).fill(0);
    this.drivers = uniformArray(this.driverValues, 'float');
    this.compile = { classOf: opts.classOf ?? litClassOf, decor: true, edges: false, ...(opts.replace && { replace: opts.replace }) };
  }

  setRoomState(index: number, warm: number, hover: number, selection: number, glow: number): void {
    const slot = this.roomStates[index];
    if (slot) slot.set(warm, hover, selection, glow);
  }

  setDriver(index: number, value: number): void {
    if (index >= 0 && index < this.driverCap) this.driverValues[index] = value;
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
      if (m instanceof MeshStandardNodeMaterial) this.applyFinal(cls, m, fade);
      cache.set(key, m);
      this.made.add(m);
    }
    return m;
  }

  /** The state (warm, hover, selection, glow) of the room a vertex belongs to; nothing where it belongs to none (-1). */
  protected roomState(r: Node<'float'> = attribute('room', 'float')): Node<'vec4'> {
    return (this.rooms.element(r.round().max(0).min(this.roomCap - 1).toInt()) as unknown as Node<'vec4'>).mul(select(r.greaterThanEqual(-0.5), float(1), float(0)));
  }

  /** Applies room tints/glows and the per-vertex night factor after any theme pattern or Foto photograph. */
  protected applyFinal(cls: string, m: MeshStandardNodeMaterial, fade: Fade): void {
    const litBase = cls.split('+')[0]!.split(':')[0]!;
    const factor = mix(float(1), attribute('night', 'float'), this.night);
    const base = m.colorNode ? (m.colorNode as Node<'vec4'>).rgb : vec3(1);
    if (FLOOR_CLASSES.has(litBase)) {
      let col: Node<'vec3'> = base;
      if (m.vertexColors) {
        col = col.mul(vertexColor().rgb);
        m.vertexColors = false;
      }
      const st = this.roomState();
      col = mix(col, vec3(LIT_WARM.r, LIT_WARM.g, LIT_WARM.b), st.x.mul(0.5));
      col = mix(col, vec3(LIT_HOVER.r, LIT_HOVER.g, LIT_HOVER.b), st.y.mul(0.3));
      col = mix(col, vec3(LIT_SEL.r, LIT_SEL.g, LIT_SEL.b), st.z.mul(0.25));
      m.colorNode = vec4(col.mul(factor), 1);
      // the night glow lights the planks, tiles or stones, not a flat sheet over them (v1's emissive map is the floor's own)
      m.emissiveNode = vec3(ROOM_GLOW.r, ROOM_GLOW.g, ROOM_GLOW.b).mul(base).mul(st.w.mul(FLOOR_GLOW));
      return;
    }
    // a cut material (the cards) keeps the alpha its colour node gives
    m.colorNode = vec4(base.mul(factor), m.colorNode && m.alphaTest > 0 ? (m.colorNode as Node<'vec4'>).a : float(1));
    if (litBase === 'glass') {
      const st = this.roomState();
      const glow = st.w;
      m.emissiveNode = vec3(ROOM_GLOW.r, ROOM_GLOW.g, ROOM_GLOW.b).mul(glow.mul(GLASS_GLOW));
      const dayOp = OPACITY.glass!;
      m.opacityNode = fade.mul(float(dayOp).add(float(LIT_GLASS - dayOp).mul(glow.min(1))));
    }
  }

  /** The floor's soft shade along the walls: black, translucent, darkest at the wall (the plane's v = 1, as v1's strip texture). */
  private shade(fade: Fade): Material {
    const m = new MeshBasicNodeMaterial({ color: new Color(0x000000), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const v = uv().y;
    m.opacityNode = fade.mul(OPACITY.shade!).mul(v.mul(v));
    m.userData.alwaysTransparent = true;
    return m;
  }

  /**
   * An emissive light or door alert, drawn additively so a dimmer vertex colour is a fainter light. Its role shapes
   * it over its uv: a `halo` falls off softly from the middle, a `beam` is a cone opening from the lamp at v = 0, a
   * car's lamp falls off faster than a halo, the hot tub's is full all over and deepens in colour from the middle
   * of its uv, and any other is full in the middle and fades to the plane's edge (a
   * bulb, lens, cap or door pane has its uv at the middle, so is full). Unlit, transparent, DoubleSide; reads its
   * per-vertex `drive` slot (0 reads `night`). `onSurface` pulls it toward the camera, off the wall or ground it lies on;
   * an LED hangs free, and seen edge-on its quad would be pulled out through the roof.
   */
  private glow(fade: Fade, onSurface: boolean): Material {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, ...(onSurface && { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }) });
    m.vertexColors = true;
    m.userData.alwaysTransparent = true;
    const d = attribute('drive', 'float');
    const idx = d.round().max(0).min(this.driverCap - 1).toInt();
    const drv = select(d.lessThan(0.5), this.night, this.drivers.element(idx) as unknown as Node<'float'>);
    // an LED's quad is its halo's size: the sprites of v1 summed (the LED's sharp core by the driver, which shrinks it by day, and the
    // halo's soft one at HALO_LEVEL by the night); a halo, a beam and a car's lamps have v1's light textures' shapes; every other glow is a plateau
    // to half its radius. r is 0 at the quad's middle and 1 at the middle of its edge
    const role = attribute('role', 'float').round(), r = uv().sub(vec2(0.5, 0.5)).length().mul(2), isLed = role.equal(ROLES.indexOf('led'));
    // v1's halo gradient (lights.js), its pools' within a few hundredths: 0.85 in the middle, 0.34 at a third of the radius, 0.09 at two thirds
    const haze = mix(mix(mix(float(0.85), float(0.34), remapClamp(r, 0, 0.32)), float(0.09), remapClamp(r, 0.32, 0.68)), float(0), remapClamp(r, 0.68, 1));
    // v1's facade wash (lights.js coneTexture): a soft triangle from the lamp, v its way out, with a faint spill beside it
    // the quad's far edge interpolates to a hair over 1, where a negative base under pow is NaN: stray dashes along the cone's end
    const v = uv().y.clamp(0, 1), aside = uv().x.sub(0.5).abs();
    const along = float(1).sub(v).max(0).pow(1.45).mul(v.mul(12).min(1).mul(0.5).add(0.5));
    const cone = along.mul(float(1).sub(aside.div(v.mul(0.365).add(0.065))).max(0).pow(1.55));
    const spill = float(1).sub(vec2(aside.mul(2.1), v.mul(1.15)).length()).max(0).pow(2.2).mul(0.28).mul(float(1).sub(v));
    const plateau = float(1).sub(smoothstep(0.5, 1, r));
    const grown = drv.sub(LED_DAY_LEVEL).div(1 - LED_DAY_LEVEL).clamp(0, 1);
    // a core smaller than a pixel would light up or not by where the pixel's middle falls, and blink as the view turns: it is
    // drawn a pixel wide, each way by itself since a quad may be seen nearly edge-on, and as much fainter as it grew
    const ledSize = mix(float(LED_DAY_SIZE), float(1), grown).mul(LED_SIZE), du = vec2(dFdx(uv().x), dFdy(uv().x)).length(), dv = vec2(dFdx(uv().y), dFdy(uv().y)).length();
    const drawn = max(vec2(ledSize, ledSize), min(vec2(du, dv).mul(2), vec2(1, 1))), share = ledSize.mul(ledSize).div(drawn.x.mul(drawn.y));
    const core = sprite(uv().sub(0.5).mul(2).div(drawn).length(), LED_CORE, LED_CORE_LEVEL, 1).mul(share), soft = sprite(r, HALO_CORE, HALO_CORE_LEVEL, HALO_PEAK);
    const isLamp = role.equal(ROLES.indexOf('carLamp')).or(role.equal(ROLES.indexOf('carLampRear')));
    const isTub = role.equal(ROLES.indexOf('tubGlow'));
    const deeper = mix(mix(vec3(1, 1, 1), vec3(...TUB_HALFWAY), remapClamp(r, 0, 0.5)), vec3(...TUB_WALL), remapClamp(r, 0.5, 1));
    // the vertex colour still multiplies it
    m.colorNode = select(isTub, deeper, vec3(1, 1, 1));
    // the hot tub's light and a pendant's shade are full all over; the soft light shapes (halo, beam, bulb halo) and the car's lamp are taken
    // toward linear by one pow with the role's exponent, which leaves every other shape as it is (a power of 1)
    const isFlat = isTub.or(role.equal(ROLES.indexOf('shadeGlow'))), isHalo = role.equal(ROLES.indexOf('halo')), isBeam = role.equal(ROLES.indexOf('beam')), isBulb = role.equal(ROLES.indexOf('bulbHalo'));
    const raw = select(isFlat, float(1), select(isHalo, haze, select(isBeam, cone.add(spill).min(1), select(isLamp, sprite(r, LAMP_CORE, LAMP_CORE_LEVEL, 1), select(isBulb, sprite(r, BULB_CORE, BULB_CORE_LEVEL, 1), plateau)))));
    const shape = raw.pow(select(isLamp, float(LAMP_GAMMA), select(isHalo.or(isBeam).or(isBulb), float(SOFT_GAMMA), float(1))));
    m.opacityNode = fade.mul(select(isLed, core.mul(drv).add(soft.mul(HALO_LEVEL).mul(this.night)), shape.mul(drv)));
    return m;
  }

  protected build(cls: string, fade: Fade, finish: Finish): Material {
    const base = cls.split(':')[0]!;
    if (base === 'shade') return this.shade(fade);
    if (base === 'glow') return this.glow(fade, cls !== LED_CLASS);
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
      let o: Node<'float'> = fade.mul(opacity ?? 1);
      if (base === 'sheer') {
        m.depthWrite = false;
        m.forceSinglePass = true;
        o = fade.mul(select(attribute('role', 'float').round().equal(ROLES.indexOf('net')), float(NET_OPACITY), float(opacity)));
      }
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
