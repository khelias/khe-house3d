// The baked theme (ADR-003): a one-storey house in one season, drawn from light computed ahead in Blender. The compiled
// scene stays for what it means, not how it looks: its batches answer the taps from a layer the camera does not
// draw, and only its lights (the LEDs, the lamps, a door's glow) are drawn. What is seen is the set's own parts,
// hung where the compiler's would be: the lid with the lift band, the car and each gate leaf with its mover.
import { Color, DoubleSide, Mesh, PlaneGeometry, SRGBColorSpace, Texture, type BufferGeometry } from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { attribute, float, mix, positionLocal, select, smoothstep, texture, uniform, uv, varying, vec2, vec3 } from 'three/tsl';
import { MeshBasicNodeMaterial, type Node, type TextureNode, type UniformNode, type WebGPURenderer } from 'three/webgpu';
import { GROUND_BAND, type Batch, type CompiledScene, type Finish, type GroupId, type MaterialRole, type Season } from '../../compiler/index.js';
import { litClassOf } from '../classes.js';
import { LED_CLASS, LitTheme } from '../lit.js';
import type { ExtraMesh, Fade } from '../theme.js';
import { settle } from './settle.js';
import { BAKED_STATES, OUTSIDE, bakedUrl, checkHead, lightmap, partGeometry, type BakedHead, type BakedLayer, type BakedSource, type BakedState } from './set.js';

type Vec3Node = Node<'vec3'>;
interface Slot { node: TextureNode; file: string; ready: UniformNode<'float', number> }

// a room's tints over its floor, softer than the lit themes': the baked floor is already lit
const HOVER = [0.44, 0.89, 1] as const, SELECT = [0.35, 0.6, 1] as const, HOVER_SHARE = 0.22, SELECT_SHARE = 0.28;
// how soon a lost picture is asked for again, and the longest wait
const RETRY_MS = [5_000, 300_000] as const;
const FLOOR_UP_TO = 0.12;
// the car's shade: how far it reaches past the car in metres, and how dark it is
const SHADE_OUT = 0.35, SHADE = 0.6;
const GLASS_DAY = 0.75, GLASS_NIGHT = 0.1, GLASS_OPACITY = 0.16;
// the floor runs into the page's colour well before its own edge; the bake makes it big enough for the neighbours by the first
export const FLOOR_FADE = [0.27, 0.49] as const;
// at rest the lid is drawn after the floor and before the glass and the lamps, which may lie in front of it; while it
// fades, after those of the house, so that they come through it as it goes. Its own lamps are drawn over it either way
const LID_ORDER = { rest: -0.5, fading: 0.5, depth: -0.1, lamps: 1 } as const;

export interface BakedLoad {
  renderer: WebGPURenderer;
  /** The Basis transcoder's folder. */
  transcoder: string;
  /** The state the first frame shows; its pictures are the only ones waited for. Whether it is night hangs on the set's own season. */
  first: { night: (season: Season) => boolean; open: boolean };
  onFile?: (settled: number, total: number) => void;
}

interface First { night: boolean; open: boolean }

export class BakedTheme extends LitTheme {
  private readonly slots: Slot[] = [];
  private gone = false;
  private readonly textures = new Map<string, Texture>();

  private constructor(readonly head: BakedHead, private readonly shapes: ReadonlyMap<string, BufferGeometry>, private readonly source: BakedSource, private readonly loader: KTX2Loader, private readonly start: First) {
    // the festive lights on the eaves would else show through the roof
    super({ classOf: (role, finish) => (role === 'led' ? LED_CLASS : litClassOf(role, finish)) });
  }

  static async load(source: BakedSource, { renderer, transcoder, first: asked, onFile }: BakedLoad): Promise<BakedTheme> {
    const get = async (file: string): Promise<Response> => {
      const r = await fetch(await bakedUrl(source, file));
      if (!r.ok) throw new Error(`baked set: ${file} answered ${r.status}`);
      return r;
    };
    const head = checkHead(await (await get('geo.json')).json());
    const first: First = { night: asked.night(seasonOfSet(head)), open: asked.open };
    const files = Object.entries(head.parts).filter(([, p]) => p.baked).map(([name]) => firstMap(name, first));
    let settled = 1;
    const tick = <T>(v: T): T => { onFile?.(++settled, files.length + 2); return v; };
    const loader = new KTX2Loader().setTranscoderPath(transcoder).detectSupport(renderer);
    try {
      const shapes = new Map<string, BufferGeometry>();
      const t = new BakedTheme(head, shapes, source, loader, first);
      const geometry = async (): Promise<void> => {
        const bin = await (await get('geo.bin')).arrayBuffer();
        for (const [name, p] of Object.entries(head.parts)) {
          const shape = partGeometry(bin, p);
          if (name === 'house' || name === 'lid') settle(shape.attributes.position!.array as Float32Array, shape.index!.array as Uint32Array);
          shapes.set(name, shape);
        }
      };
      await Promise.all([geometry().then(tick), ...files.map((f) => t.picture(f).then(tick))]);
      return t;
    } catch (e) {
      loader.dispose();
      throw e;
    }
  }

  private async picture(file: string): Promise<Texture> {
    const have = this.textures.get(file);
    if (have) return have;
    const t = await this.loader.loadAsync(await bakedUrl(this.source, file));
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    this.textures.set(file, t);
    return t;
  }

  /** Fetches the states the first frame did not show and puts each in its place as it comes; `changed` draws again. */
  async afterFirstFrame(changed: () => void): Promise<void> {
    let left = this.slots;
    // a wall tablet stays open for weeks: a picture lost to a moment without network is asked for again
    for (let wait = 0; left.length && !this.gone; wait = Math.min(RETRY_MS[1], wait ? wait * 2 : RETRY_MS[0])) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      const got = await Promise.all(left.map(async (s) => {
        const t = this.gone ? null : await this.picture(s.file).catch(() => null);
        if (this.gone) t?.dispose();
        if (!t || this.gone) return false;
        const blank = s.node.value;
        s.node.value = t;
        s.ready.value = 1;
        blank.dispose();
        changed();
        return true;
      }));
      left = left.filter((_, i) => !got[i]);
    }
    this.loader.dispose();
  }

  /** The compiled scene's season the set goes with: winter's festive lights are there without its snow too, spring and autumn have none. */
  get season(): Season {
    return seasonOfSet(this.head);
  }

  /** No snow falls over winter without its snow, though the scene has winter's lights. */
  get snowless(): boolean {
    return this.head.season === 'bare';
  }

  /** The page's colour round the view for a night grade. */
  backdrop(night: number): Color {
    const c = (v: readonly [number, number, number]): Color => new Color().setRGB(v[0], v[1], v[2], SRGBColorSpace);
    return c(this.head.bg.day).lerp(c(this.head.bg.night), night);
  }

  get holds(): readonly BakedLayer[] {
    return this.head.holds ?? [];
  }

  /** The lights alone; a camera's fan lies under the snow. */
  drawn(b: Pick<Batch, 'class' | 'group'>): boolean {
    return b.class.split(':')[0] === 'glow' && b.group !== 'fans';
  }

  /** The lamps that lift with the lid lie on it. */
  order(b: Pick<Batch, 'band'>): number {
    return b.band === 0 ? LID_ORDER.lamps : 0;
  }

  /** The LEDs' wash on the wall is in the pictures, and so is what Tulevik's lamps throw on the ground: added again, black adds nothing. */
  override roleColor(role: MaterialRole, finish: Finish, group?: GroupId): Color {
    return role === 'wash' || (role === 'halo' && group === 'future') ? new Color(0) : super.roleColor(role, finish);
  }

  extra(compiled: CompiledScene, fadeOf: (band: number) => Fade): ExtraMesh[] {
    if (compiled.bands > 1) throw new Error('the baked theme draws one-storey houses only');
    const car = this.shapes.get('car');
    const parts = Object.entries(this.head.parts).map(([name, p]): ExtraMesh => {
      const part = name.replace(/^glass-/, ''), band = part === 'lid' ? 0 : GROUND_BAND;
      const mover = part === 'car' ? 'car' : part.startsWith('gate-') ? part.slice('gate-'.length) : undefined;
      const group: GroupId = part === 'car' ? 'car' : part === 'trees' ? 'trees' : 'static';
      const material = p.baked ? this.surface(name, fadeOf(0), fadeOf(band)) : this.glass(fadeOf(band));
      const mesh = new Mesh(this.shapes.get(name), material);
      mesh.name = `baked ${name}`;
      if (name === 'floor') mesh.renderOrder = -1;
      if (name === 'lid') mesh.renderOrder = LID_ORDER.rest;
      return { mesh, group, band, ...(mover && { mover }), ...(name === 'lid' && { fadingOrder: LID_ORDER.fading }), ...(name === 'blocks' && { blocks: true as const }) };
    });
    const lid = this.shapes.get('lid');
    if (lid) parts.push({ mesh: this.lidDepth(lid), group: 'static', band: 0, fadingOrder: LID_ORDER.fading + LID_ORDER.depth });
    return car ? [...parts, { mesh: this.carShade(car), group: 'car', band: GROUND_BAND, mover: 'car' }] : parts;
  }

  private slot(file: string, stand: { file: string; node: TextureNode }): Vec3Node {
    if (file === stand.file) return stand.node.rgb;
    // until its picture comes the stand-in shows; a blank of its own holds its place, since two nodes over
    // one texture become one binding and the later picture would replace them both
    const blank = new Texture();
    const node = texture(blank, uv()), ready = uniform(0);
    this.slots.push({ node, file, ready });
    return mix(stand.node.rgb, node.rgb, ready);
  }

  /** Night over day, and at night each room between its dark and its lit picture by its own lamp. */
  private lit(part: string, open: boolean, stand: { file: string; node: TextureNode }): Vec3Node {
    const at = (s: BakedState): Vec3Node => this.slot(lightmap(part, s, open), stand);
    const [day, night, dark] = BAKED_STATES.map(at) as [Vec3Node, Vec3Node, Vec3Node];
    return mix(day, mix(dark, night, this.room().w.clamp(0, 1)), this.night);
  }

  // looked up per vertex and blended across the face: a room's number blended there would name another room
  private room(): Node<'vec4'> {
    const r = attribute('room', 'float');
    return varying(this.roomState(select(r.greaterThanEqual(OUTSIDE), r.sub(OUTSIDE), r)));
  }

  private surface(part: string, roof: Fade, own: Fade): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide, fog: false });
    // one node for the first frame's picture, so it is read once however many slots it stands in for
    const file = firstMap(part, this.start), stand = { file, node: texture(this.textures.get(file), uv()) };
    let c = this.lit(part, false, stand);
    if (part === 'house') {
      c = mix(this.lit(part, true, stand), c, roof);
      const st = this.room(), floor = varying(select(positionLocal.y.lessThan(FLOOR_UP_TO).and(attribute('room', 'float').lessThan(OUTSIDE)), float(1), float(0)));
      c = mix(c, vec3(...HOVER), st.y.mul(floor).mul(HOVER_SHARE));
      c = mix(c, vec3(...SELECT), st.z.mul(floor).mul(SELECT_SHARE));
    }
    m.colorNode = c;
    if (part === 'floor') {
      // over the page's one colour, so no horizon shows
      m.transparent = true;
      m.depthWrite = false;
      m.userData.alwaysTransparent = true;
      m.opacityNode = float(1).sub(smoothstep(...FLOOR_FADE, uv().sub(vec2(0.5, 0.5)).length()));
    } else m.opacityNode = own;
    if (part === 'lid') {
      // transparent at rest too: three compiles a material again to make it so, which would stall the lift
      m.transparent = true;
      m.forceSinglePass = true;
      m.userData.alwaysTransparent = true;
    }
    this.made.add(m);
    return m;
  }

  /** The lid's depth alone, just before its colour: a lid half gone shows the house under it, not its own far side and trusses. */
  private lidDepth(lid: BufferGeometry): Mesh {
    // a hair further off than the colour, which has to pass it
    const m = new MeshBasicNodeMaterial({ side: DoubleSide, fog: false, transparent: true, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    m.forceSinglePass = true;
    m.userData.alwaysTransparent = true;
    this.made.add(m);
    const mesh = new Mesh(lid, m);
    mesh.name = 'baked lid-depth';
    mesh.renderOrder = LID_ORDER.rest + LID_ORDER.depth;
    return mesh;
  }

  /** The ground under the car, dark and soft at the edge: not in the pictures, so it leaves with the car. */
  private carShade(car: BufferGeometry): Mesh {
    car.computeBoundingBox();
    const { min, max } = car.boundingBox!, m = new MeshBasicNodeMaterial({ color: 0x000000, fog: false, transparent: true, depthWrite: false });
    const g = new PlaneGeometry(max.x - min.x + 2 * SHADE_OUT, max.z - min.z + 2 * SHADE_OUT).rotateX(-Math.PI / 2).translate((min.x + max.x) / 2, min.y + 0.03, (min.z + max.z) / 2);
    const edge = uv().sub(0.5).abs().mul(-2).add(1).mul(vec2(max.x - min.x, max.z - min.z)).mul(0.5);
    m.userData.alwaysTransparent = true;
    m.opacityNode = smoothstep(0, SHADE_OUT * 2, edge.x).mul(smoothstep(0, SHADE_OUT * 2, edge.y)).mul(SHADE);
    this.made.add(m);
    const mesh = new Mesh(g, m);
    mesh.name = 'baked car-shade';
    return mesh;
  }

  private glass(own: Fade): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide, fog: false, transparent: true, depthWrite: false });
    m.userData.alwaysTransparent = true;
    m.colorNode = vec3(mix(float(GLASS_DAY), float(GLASS_NIGHT), this.night));
    m.opacityNode = own.mul(GLASS_OPACITY);
    this.made.add(m);
    return m;
  }

  override dispose(): void {
    super.dispose();
    this.gone = true;
    this.loader.dispose();
    this.textures.forEach((t) => t.dispose());
    this.textures.clear();
  }
}

const seasonOfSet = (head: BakedHead): Season => (['winter', 'bare'].includes(head.season ?? 'winter') ? 'winter' : 'summer');

/** The one picture of a part the first frame needs; the house alone has its own with the roof off. */
const firstMap = (part: string, { night, open }: First): string => lightmap(part, night ? 'dark' : 'day', open && part === 'house');
