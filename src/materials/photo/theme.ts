// PhotoTheme (Foto): Päris's materials with the photographs over them (v1 house3d/scene/photo.js), as
// node materials: a detail photograph per house surface in world space, the photographed lawn, meadow,
// road and paving, the photographed sky as background and environment, and a backdrop and meadow fog in
// the baked horizon haze. Built from loaded KTX2 maps (PhotoTheme.load) or from none: a map that is
// missing leaves its surface as Päris draws it, so the asset-free theme is Päris plus the haze.
import { BackSide, type BufferGeometry, Color, DoubleSide, EquirectangularReflectionMapping, Fog, Mesh, RepeatWrapping, Scene, SphereGeometry, type Texture } from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, PMREMGenerator, type Material, type Node, type NodeBuilder, type WebGPURenderer } from 'three/webgpu';
import { asin, attribute, cameraFar, cameraPosition, clamp, float, max, mix, normalMap, normalView, positionGeometry, positionLocal, positionView, positionWorld, reference, select, smoothstep, texture, transformNormalToView, uv, vec2, vec3, vec4 } from 'three/tsl';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ROLES, type CompileOptions, type Finish, type MaterialRole } from '../../compiler/index.js';
import { finishKey, LitTheme } from '../lit.js';
import { patternFor } from '../tsl/index.js';
import type { Fade, PropModel } from '../theme.js';
import { DETAILS, SURFACES, isDetail, isSurface, photoClassOf, photoFiles, splitClass, type SurfaceName } from './details.js';
import { CARD_FILES, CARD_OF, CARD_ROLES, cardArray, type CardRole } from './cards.js';
import { Haze, detailNodes, lawnColor, lawnNight, meadowColor } from './nodes.js';
import { SKIES, type SkyName } from './skies.js';
import { MODELS, PROP_KINDS, mapFile, modelFile, modelMapFiles, modelMaterial, parseModels, propModel, wholeKinds } from './props.js';

export type Quality = 'low' | 'medium' | 'high';

/** What a PhotoTheme is built from; every texture optional. */
export interface PhotoAssets {
  quality?: Quality;
  /** Fixed capacity of the per-room tint/glow uniform array; defaults to MAX_ROOMS. */
  roomCap?: number;
  /** Fixed capacity of the glow driver uniform array; defaults to MAX_DRIVERS. */
  driverCap?: number;
  /** KTX2 maps by file name (details.ts), wrapping set. */
  textures?: Readonly<Record<string, Texture>>;
  /** The skies' panoramas; a sky without one is drawn from the haze (flat). */
  skies?: Partial<Record<SkyName, Texture>>;
  /** The glTF props by kind (assets/<kind>.glb), their maps among `textures`. */
  models?: Readonly<Record<string, PropModel>>;
  /** Kinds drawn as models; by default those whose model and colour maps are all in (v1 `whole`). Only kinds with a model count. */
  replace?: readonly string[];
  /** The card files joined into one array texture (cardArray): with it the theme asks the compiler for its foliage tier and draws the cards. */
  cards?: Texture;
  /** Asks for the foliage tier without the cards' texture (the asset-free layout the Node budgets count); defaults to whether `cards` is set. */
  foliage?: boolean;
}

export interface PhotoEnvironment {
  /** The panorama, or the haze's median colour for a flat sky. */
  background: Texture | Color;
  environment: Texture;
  /** Radians about y for scene.backgroundRotation and environmentRotation: the panorama's sun at ours. */
  rotation: number;
  backgroundIntensity: number;
  environmentIntensity: number;
  /** For scene.fog's colour: the sky's horizon in its light. */
  fog: Color;
  dispose(): void;
}

// v1's sky light: the panorama and haze at SKY, the environment at ENV, both dimmed with daylight
// (the dusk's with its square); the backdrop at BACKDROP of the far plane, drawn up to BACKDROP_TOP
// radians; the meadow fogs out to MEADOW_FOG of the way to it.
const SKY = 0.75, ENV = 0.45, OVERCAST_ENV = 0.7, BACKDROP = 0.9, BACKDROP_TOP = 0.1, MEADOW_FOG = 0.8, NORMAL = 0.6;
export const daylight = (alt: number): number => Math.min(1, Math.max(0.06, (alt + 6) / 14));

/** The lit classes whose Päris pattern a surface photograph replaces. */
const SURFACE_OF_LIT: Partial<Record<string, SurfaceName>> = { lawn: 'grass', road: 'asphalt', pavers: 'paving' };

/** The meadow's material: the scene's fog replaced by one into the haze behind it, reaching the backdrop. */
class MeadowMaterial extends MeshStandardNodeMaterial {
  constructor(private readonly haze: Haze) {
    super();
  }
  override setupFog(builder: NodeBuilder, out: Node): Node {
    const fog = (builder as NodeBuilder & { scene?: { fog?: unknown } }).scene?.fog;
    if (!(fog instanceof Fog)) return super.setupFog(builder, out);
    const o = out as Node<'vec4'>;
    const f = smoothstep(reference('near', 'float', fog), max(cameraFar.mul(BACKDROP * MEADOW_FOG), reference('far', 'float', fog)), positionView.z.negate());
    return vec4(mix(o.rgb, this.haze.at(positionWorld.sub(cameraPosition)), f), o.a);
  }
}

export class PhotoTheme extends LitTheme {
  override readonly compile: CompileOptions;
  readonly quality: Quality;
  readonly haze = new Haze();
  private readonly tex: Readonly<Record<string, Texture>>;
  private shell: Mesh | null = null;
  private readonly models: Readonly<Record<string, PropModel>>;
  /** The panoramas in hand: those the theme was built with, then the late ones (loadSky). */
  private readonly skies: Partial<Record<SkyName, Texture>>;
  /** Where load() fetched from; unset for a theme built by hand, which cannot load a sky later. */
  private root: string | null = null;
  private flat = false;
  private readonly loading = new Map<SkyName, Promise<boolean>>();
  /** Skies whose fetch failed: not asked for again. */
  private readonly failed = new Set<SkyName>();

  constructor(private readonly assets: PhotoAssets = {}) {
    const tex = assets.textures ?? {}, models = assets.models ?? {};
    const replace = (assets.replace ?? wholeKinds(models, tex, !!assets.cards)).filter((k) => models[k]);
    super({
      replace,
      ...(assets.roomCap !== undefined && { roomCap: assets.roomCap }),
      ...(assets.driverCap !== undefined && { driverCap: assets.driverCap }),
      pattern: (cls, finish) => {
        const s = SURFACE_OF_LIT[cls];
        return s && tex[SURFACES[s].map] ? null : patternFor(cls, finish);
      },
    });
    this.tex = tex;
    this.quality = assets.quality ?? 'high';
    this.models = models;
    this.skies = { ...assets.skies };
    this.compile = { classOf: photoClassOf, decor: true, edges: false, replace, ...((assets.foliage ?? !!assets.cards) && { foliage: this.quality === 'low' ? 'low' : 'high' }) };
  }

  /**
   * The asset-free layout with the props' geometry, for counting in Node: no textures, the models parsed
   * from `.glb` bytes by kind, every parsed kind replaced (its parts then plain, in their tint or white), the foliage tier asked for.
   */
  static async layout({ quality = 'high', glb }: { quality?: Quality; glb: Readonly<Record<string, ArrayBuffer>> }): Promise<PhotoTheme> {
    const models = await parseModels(glb);
    return new PhotoTheme({ quality, models, replace: Object.keys(models), foliage: true });
  }

  /**
   * Loads the maps and skies from `base` (assets/ as served, the Basis transcoder in its
   * `basis/`), through the renderer's compressed formats (`await renderer.init()` first). Whatever fails
   * to load is left out; the theme always comes back. `flatSky` skips the panoramas and draws the sky from the haze.
   * `skies` (default day and dusk) are the panoramas fetched now, the others come with `loadSky`.
   * `props` (default: every kind) are the glTF props loaded with their maps; a kind whose model or a colour map fails keeps its shapes.
   * `onFile` is told how many of the files have settled (loaded or failed) out of how many there are: `(0, total)` before the first request, `(0, 0)` when there are none (no KTX2 support).
   */
  static async load(
    base: string,
    { quality = 'high', renderer, flatSky = false, props = PROP_KINDS, skies: wanted = ['day', 'dusk'], onFile }: { quality?: Quality; renderer: WebGPURenderer; flatSky?: boolean; props?: readonly string[]; skies?: readonly SkyName[]; onFile?: (settled: number, total: number) => void },
  ): Promise<PhotoTheme> {
    const root = base.endsWith('/') ? base : `${base}/`;
    let loader: KTX2Loader;
    try {
      loader = new KTX2Loader().setTranscoderPath(`${root}basis/`).detectSupport(renderer);
    } catch {
      onFile?.(0, 0);
      return new PhotoTheme({ quality });
    }
    let settled = 0, total = 0;
    const counted = <T>(p: Promise<T>): Promise<T> => (onFile ? p.finally(() => onFile(++settled, total)) : p);
    const get = (file: string): Promise<Texture | null> => counted(loader.loadAsync(root + file).catch(() => null));
    const kinds = props.filter((k) => MODELS[k]), modelMaps = modelMapFiles(kinds, quality === 'high');
    const files = photoFiles(quality === 'high'), skyNames: readonly SkyName[] = flatSky ? [] : wanted;
    // the card files, whichever props are asked for (a prop's needles and fronds are layers of the card array)
    const cardFiles = CARD_FILES.filter((f) => !modelMaps.includes(f));
    const gltf = new GLTFLoader();
    total = files.length + skyNames.length + modelMaps.length + kinds.length + cardFiles.length;
    onFile?.(0, total);
    const [maps, skies, partMaps, gltfs, cardMaps] = await Promise.all([
      Promise.all(files.map(get)), Promise.all(skyNames.map((s) => get(SKIES[s].file))), Promise.all(modelMaps.map(get)),
      Promise.all(kinds.map((k) => counted(gltf.loadAsync(root + modelFile(k)).catch(() => null)))), Promise.all(cardFiles.map(get)),
    ]);
    loader.dispose();
    const textures: Record<string, Texture> = {};
    files.forEach((f, i) => {
      const t = maps[i];
      if (!t) return;
      t.wrapS = t.wrapT = RepeatWrapping;
      t.anisotropy = quality === 'low' ? 4 : 8;
      textures[f] = t;
    });
    modelMaps.forEach((f, i) => {
      const t = partMaps[i];
      if (!t) return;
      t.anisotropy = quality === 'low' ? 4 : 8;
      textures[f] = t;
    });
    cardFiles.forEach((f, i) => {
      const t = cardMaps[i];
      if (t) textures[f] = t;
    });
    const cards = cardArray(textures);
    if (cards) cards.anisotropy = quality === 'low' ? 4 : 8;
    const models: Record<string, PropModel> = {};
    kinds.forEach((k, i) => {
      const g = gltfs[i];
      if (!g) return;
      try {
        models[k] = propModel(k, g.scene);
      } catch {
        // a model that will not merge leaves its kind's shapes in place
      }
      g.scene.traverse((o) => {
        const m = (o as Mesh).material;
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
        if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose();
      });
    });
    const sky: Partial<Record<SkyName, Texture>> = {};
    skyNames.forEach((s, i) => {
      const t = skies[i];
      if (!t) return;
      t.mapping = EquirectangularReflectionMapping;
      sky[s] = t;
    });
    const theme = new PhotoTheme({ quality, textures, skies: sky, models, ...(cards && { cards }) });
    theme.root = root;
    theme.flat = flatSky;
    return theme;
  }

  /** Whether the panorama of a sky is in hand (a flat sky is drawn from the haze). */
  hasSky(name: SkyName): boolean {
    return !!this.skies[name];
  }

  /**
   * Fetches a sky's panorama after the theme is built, on a KTX2 loader of its own (disposed after), for a season or
   * weather that arrives late; until it does `environment()` draws the haze's flat sky. Resolves true when the panorama is
   * in hand, false when it cannot be had (a flat theme, one built by hand, a failed fetch); a load in flight is shared.
   */
  loadSky(name: SkyName, renderer: WebGPURenderer): Promise<boolean> {
    if (this.skies[name]) return Promise.resolve(true);
    if (this.flat || this.root === null || this.failed.has(name)) return Promise.resolve(false);
    const root = this.root;
    let pending = this.loading.get(name);
    if (!pending) {
      pending = (async () => {
        let loader: KTX2Loader | null = null;
        try {
          loader = new KTX2Loader().setTranscoderPath(`${root}basis/`).detectSupport(renderer);
          const t = await loader.loadAsync(root + SKIES[name].file);
          t.mapping = EquirectangularReflectionMapping;
          this.skies[name] = t;
          return true;
        } catch {
          this.failed.add(name);
          return false;
        } finally {
          loader?.dispose();
          this.loading.delete(name);
        }
      })();
      this.loading.set(name, pending);
    }
    return pending;
  }

  prop(kind: string): PropModel | undefined {
    return this.compile.replace?.includes(kind) ? this.models[kind] : undefined;
  }

  propMaterialKey(kind: string, part: string, band: number): string {
    return `prop|${kind}|${part}|${band}`;
  }

  /** A model part's material per band (v1: one per part and scope), reading that band's fade. */
  propMaterial(kind: string, part: string, band: number, fade: Fade, finish: Finish): Material {
    const cache = this.cacheOf(fade);
    const key = this.propMaterialKey(kind, part, band);
    let m = cache.get(key);
    if (!m) {
      const p = MODELS[kind]?.[part] ?? {}, map = p.map ? this.tex[mapFile(kind, part)] : undefined;
      const normal = map && p.normal && this.quality === 'high' ? this.tex[mapFile(kind, part, '-normal')] : undefined;
      m = modelMaterial(p, finish, fade, map, normal);
      cache.set(key, m);
      this.made.add(m);
    }
    return m;
  }

  override materialKey(cls: string, band: number, finish: Finish): string {
    return `${cls}|${band}|${finishKey(splitClass(cls).lit, finish)}`;
  }

  /** A card role's colour: the needles' is the hedge's with the map's mean divided out (as a thuja's needles were), the rest's their own. */
  override roleColor(role: MaterialRole, finish: Finish): Color {
    const c = super.roleColor(role, finish);
    if (role !== 'needleCard') return c;
    const mean = MODELS.thuja!.needles!.mean!;
    return super.roleColor('hedge', finish).multiply(new Color(1 / mean[0], 1 / mean[1], 1 / mean[2]));
  }

  protected override build(cls: string, fade: Fade, finish: Finish): Material {
    const { lit, photo } = splitClass(cls);
    if (lit === 'card') return this.card(fade);
    const m = super.build(lit, fade, finish);
    if (!photo || !(m instanceof MeshStandardNodeMaterial)) return m;
    if (isSurface(photo)) return this.surface(m, photo);
    if (isDetail(photo)) this.detail(m, photo, finish);
    return m;
  }

  /**
   * The card class (v1's leaf, twig, needle and tuft materials as one): the card's layer of the array by its vertices' role,
   * times the role's tint and the card's shade (the vertex colour), cut at the layer's alpha (the alpha scaled so the one
   * alphaTest of 0.5 cuts there, which three's shadow pass reads too), alpha-to-coverage, both faces, matt. A tuft takes the
   * lawn's night grade and a normal that stays up on both faces. Without the array a card is its tint, whole.
   */
  private card(fade: Fade): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: DoubleSide });
    m.vertexColors = true;
    m.opacityNode = fade;
    const array = this.assets.cards;
    if (!array) return m;
    m.alphaTest = 0.5;
    m.alphaToCoverage = true;
    const role = attribute('role', 'float').round(), index = (r: CardRole): number => ROLES.indexOf(r);
    const by = (f: (r: CardRole) => number): Node<'float'> => CARD_ROLES.reduce<Node<'float'>>((acc, r) => select(role.equal(index(r)), float(f(r)), acc), float(f('leafCard')));
    const tuft = role.equal(index('tuft'));
    const sample = (texture(array, uv()) as unknown as { depth(layer: Node): Node<'vec4'> }).depth(by((r) => CARD_OF(r).layer).toInt());
    m.colorNode = vec4(select(tuft, lawnNight(sample.rgb, this.night), sample.rgb), sample.a.mul(0.5).div(by((r) => CARD_OF(r).cut)));
    m.normalNode = select(tuft, transformNormalToView(vec3(0, 1, 0)), normalView);
    return m;
  }

  /** A surface photograph on the surface's UV in place of Päris's pattern (v1 start()). */
  private surface(m: MeshStandardNodeMaterial, name: SurfaceName): MeshStandardNodeMaterial {
    const s = SURFACES[name], map = this.tex[s.map], p = uv().mul(s.repeat);
    let out = m;
    if (name === 'meadow') {
      out = new MeadowMaterial(this.haze);
      out.copy(m);
      m.dispose();
    }
    if (!map) return out;
    if ('roughness' in s) out.roughness = s.roughness;
    if (name === 'grass') out.colorNode = vec4(lawnColor(map, s, this.night), 1);
    else if (name === 'meadow') out.colorNode = vec4(meadowColor(map, s), 1);
    else out.colorNode = vec4('mean' in s ? texture(map, p).rgb.div(vec3(...s.mean)) : texture(map, p).rgb, 1);
    // the paving keeps the model's colour (its mean divided out); the rest show the photograph's own or a tint
    out.vertexColors = 'mean' in s;
    const rough = 'rough' in s ? this.tex[s.rough] : undefined;
    if (rough) out.roughnessNode = float(out.roughness).mul(texture(rough, p).g);
    const normal = this.quality === 'high' && 'normal' in s ? this.tex[s.normal] : undefined;
    if (normal) out.normalNode = normalMap(texture(normal, p), vec2(NORMAL, NORMAL));
    return out;
  }

  /** A detail photograph multiplied over Päris's surface and its pattern (v1 dressDetail). */
  private detail(m: MeshStandardNodeMaterial, name: keyof typeof DETAILS, finish: Finish): void {
    const d = DETAILS[name], map = this.tex[d.map];
    if (!map) return;
    const angle = d.grain === 'look' ? (finish.cladding.pattern === 'boards' ? finish.cladding.angle_deg : 0) : d.grain;
    const normal = this.quality === 'high' && 'normal' in d ? this.tex[d.normal] : undefined;
    const nodes = detailNodes(d, angle, map, normal);
    const below = m.colorNode ? (m.colorNode as Node<'vec4'>).rgb : vec3(1);
    m.colorNode = vec4(below.mul(nodes.color), 1);
    if (nodes.normal && !m.normalNode) m.normalNode = nodes.normal;
  }

  /**
   * The backdrop: a shell at the camera, BACKDROP of its far plane out, in the haze, opaque below the
   * horizon and fading out up to the clean edge, so a "puresky"'s smeared fill never shows. One per
   * theme, for the caller's scene; the theme disposes it.
   */
  backdrop(): Mesh {
    if (this.shell) return this.shell;
    const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, transparent: true, fog: false });
    const dir = positionGeometry.normalize();
    m.colorNode = this.haze.at(dir);
    m.opacityNode = float(1).sub(smoothstep(0, this.haze.clean, asin(clamp(dir.y, -1, 1))));
    m.positionNode = positionLocal.mul(cameraFar.mul(BACKDROP)).add(cameraPosition);
    const mesh = new Mesh(new SphereGeometry(1, 48, 12, 0, 2 * Math.PI, Math.PI / 2 - BACKDROP_TOP, Math.PI / 2 + BACKDROP_TOP), m);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    mesh.name = 'backdrop';
    return (this.shell = mesh);
  }

  /**
   * The sky at the sun (`sun` a world direction toward it): background, PMREM environment, their turn
   * and light, the fog's colour (v1 sky()); also turns and lights the haze. The renderer must be
   * initialised. A sky with no panorama is flat: the haze's median as background, the environment
   * rendered from a sphere in the haze.
   */
  environment(renderer: WebGPURenderer, { sky = 'day', sun = [0, 1, 0] }: { sky?: SkyName; sun?: readonly [number, number, number] } = {}): PhotoEnvironment {
    const s = SKIES[sky], pano = this.skies[sky];
    const rotation = (s.sunU - 0.5) * 2 * Math.PI - Math.atan2(sun[2], sun[0]);
    const alt = (Math.asin(sun[1] / Math.hypot(...sun)) * 180) / Math.PI, day = daylight(alt), dim = sky === 'dusk' ? day * day : day, env = sky === 'overcast' ? OVERCAST_ENV : ENV;
    const pmrem = new PMREMGenerator(renderer);
    this.haze.setSky(sky);
    // a flat sky is rendered in the panorama's own frame, so the same rotation turns it
    const flat = pano ? null : this.hazeSphere();
    const target = pano ? pmrem.fromEquirectangular(pano) : pmrem.fromScene(flat!);
    this.haze.turn.value = rotation;
    this.haze.intensity.value = SKY * dim;
    return {
      background: pano ?? this.haze.median().multiplyScalar(SKY * dim),
      environment: target.texture,
      rotation,
      backgroundIntensity: SKY * dim,
      environmentIntensity: env * dim,
      fog: new Color(...s.horizon).multiplyScalar(SKY * dim),
      dispose: () => {
        target.dispose();
        pmrem.dispose();
        flat?.traverse((o) => {
          if (o instanceof Mesh) {
            (o.geometry as BufferGeometry).dispose();
            (o.material as Material).dispose();
          }
        });
      },
    };
  }

  /** A sphere in the haze at the panorama's own turn and full light, for a flat sky's environment. */
  private hazeSphere(): Scene {
    const scene = new Scene(), m = new MeshBasicNodeMaterial({ side: BackSide });
    m.colorNode = this.haze.at(positionGeometry);
    scene.add(new Mesh(new SphereGeometry(1, 64, 32), m));
    this.haze.turn.value = 0;
    this.haze.intensity.value = 1;
    return scene;
  }

  override dispose(): void {
    super.dispose();
    Object.values(this.skies).forEach((t) => t.dispose());
    Object.values(this.models).forEach((m) => m.parts.forEach((p) => p.geometry.dispose()));
    if (this.shell) {
      this.shell.geometry.dispose();
      (this.shell.material as Material).dispose();
      this.shell = null;
    }
  }
}
