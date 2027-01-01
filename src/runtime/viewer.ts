// The runtime shell: a viewer you mount on an element. It draws a house model in Simple, Paris or Foto
// (the compiler's scene dressed by a theme), with orbit controls, a home view, the storey view, layer
// switches, the sun and the night, real night lights, markers and taps, and a quality governor that lowers
// the pixel ratio when frames run slow. Rendering is on demand: it draws while something moves or after
// `invalidate()`. The method names follow v1's `mount` result where they say the same thing; v1's getters are
// methods here, and the README maps each v1 call to its v2 form.
import { Box3, Mesh, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, Vector4, type Object3D } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js';
import { WebGPURenderer } from 'three/webgpu';
import { compileScene, GROUND_BAND, GROUP_IDS, type CompiledScene, type GroupId, type Season } from '../compiler/index.js';
import { gridBearing, homeBox, inRects, levelOf, loadModel, modelFrame, storeyName, storeysOf, sunDirection, sunPosition, type HouseModel, type Vec3 } from '../core/index.js';
import { BakedTheme, LitTheme, PICK_LAYER, PhotoTheme, RealTheme, SimpleTheme, assembleScene, type AssembledScene, type BakedLoad, type BakedSource, type Theme } from '../materials/index.js';
import { bakedNight, createBakedRig } from './baked.js';
import { CarRig } from './car.js';
import { createSnowfall, type Snowfall } from './snowfall.js';
import { Flight, framePose, freeFrame, goalPose, poseOf, shiftCentre, type FlightGoal, type FreeFrame, type Inset, type Pose } from './flight.js';
import { NEAR, dirOf, fitNear, frameLoop, frameStep, homeCamera, isTap, syncCamera, type HomeBox } from './frame.js';
import { DoorAlerts } from './doors.js';
import { GlowDrivers } from './glows.js';
import { Governor, fitRatio, sharpGovernor, startLevel, type Level, type QualityHint } from './governor.js';
import { Levels } from './levels.js';
import { MAX_LIGHTS, createLightRig, type LightRig } from './lights.js';
import { OVERLAY_STYLE, createOverlay, type Overlay, type OverlayChip, type OverlayDeps, type OverlayElement, type OverlayMarker } from './overlay.js';
import { icon } from './icons.js';
import { carWins, pickFeature, pickRoom, tapAction, type Tap } from './picking.js';
import { SKY_ALT, createRig, sunVector, type Rig } from './rig.js';
import { createProgress, mountStages, type ProgressTracker } from './progress.js';
import { createStudioRig, type StudioRig } from './studio.js';
import { RoomTints } from './rooms.js';
import { seasonOf, type SeasonChoice } from './season.js';
import { fotoSky, loadOvercastLate, needsOvercast, type Weather } from './sky.js';
import { TRAIL_STYLE, createTrail } from './trail.js';

export type ThemeName = 'simple' | 'real' | 'photo' | 'baked';
/** A switchable layer: a compiled group (Tulevik is `future`; the car; the camera fans), `markers` (the overlay's markers and chips) or `winter`, which is the season. */
export type LayerChoice = Exclude<GroupId, 'static' | 'icicles' | 'cuts'> | 'winter' | 'markers';
type GroupLayer = Exclude<LayerChoice, 'markers' | 'winter'>;
const GROUPS_OFF_LIST: readonly GroupId[] = ['static', 'icicles', 'cuts'];

/** Whether a theme draws light: Päris and Foto do, Simple's wireframe does not. */
export const isLit = (theme: ThemeName): boolean => theme !== 'simple';

/** A place for the real sun: latitude and longitude in degrees, and `bearing`, the grid azimuth of the model's +x axis. */
export interface SunPlace {
  lat: number;
  lon: number;
  bearing: number;
}
/** The sun at a place and time: altitude in degrees, the unit direction towards it in the model's axes, and the time. */
export interface SunNow {
  alt: number;
  dir: Vec3;
  time: Date;
}
/** The camera's place: where it is and what it looks at, model metres. */
export interface ViewState {
  position: [number, number, number];
  target: [number, number, number];
}
/** The home view's camera for the current size, or under an inset for the part it leaves free: its lens and aspect. */
export interface HomeCameraInfo extends ViewState {
  fov: number;
  aspect: number;
}

/** The sun at `time` over `place`, as v1's `setSun` works it out (NOAA's position, the grid bearing of the azimuth, the model's turn). */
export function sunAt(place: SunPlace, time: Date): SunNow {
  const p = sunPosition(time, place.lat, place.lon);
  return { alt: p.altitude, dir: sunDirection(p.altitude, gridBearing(p.azimuth, place.lon), place.bearing), time };
}

export interface ViewerOptions {
  theme?: ThemeName;
  /** Foto's assets base URL (its textures, models and skies). */
  assets?: string;
  quality?: 'low' | 'high';
  /** The baked theme's set (scripts/house3d-bake-light.sh): its folder, or a file's address by its name. A one-storey house in the set's own season, with the layers it holds (ADR-003); `assets` holds the transcoder. */
  baked?: BakedSource;
  /** Foto's sky above the dusk: 'clear' or 'overcast', else (the default) the season's, overcast in winter as v1 shows it. Päris and Simple ignore it. */
  weather?: Weather;
  /** The sun's altitude in degrees at the start (a fixed azimuth, until `setSun(place)` gives a place); below the horizon is night (the real lights and the glows come on). Default 40. */
  sun?: number;
  /** The storey seen from inside, or null with the roof on (default); wins over `mode`. */
  level?: number | null;
  /** 'open' is the top storey from inside, 'roof' (default) the roof on. */
  mode?: 'roof' | 'open';
  /** The camera to start from (a remount keeps the view): `view()`'s result. */
  view?: ViewState;
  /** The home view's margin, a share of the view's width and height kept clear round the house, 0 to 0.4 (default 0.15). */
  homeMargin?: number;
  /** The view's width, CSS pixels, under which rooms go without their names (default 420). */
  narrowBelow?: number;
  /** What covers the view's edges from the start (`setInset`). */
  inset?: Inset;
  reduceMotion?: boolean;
  /** Draws through WebGL2 even where WebGPU exists (the picture tests). */
  forceWebGL?: boolean;
  /** The season a foliage theme draws (Foto: leaf cards in summer, bare crowns with twigs in winter); 'auto', the default, follows the date. */
  season?: SeasonChoice;
  /** Layers that start switched off (Tulevik is `future`). */
  off?: readonly LayerChoice[];
  /** Falling snow in winter, never with reduced motion; it keeps the frame loop drawing while it shows. Default false. */
  snowfall?: boolean;
  /** The car's state at the start (`away` by default). */
  car?: 'away' | 'parked' | 'arrive';
  /** 'glow' keeps the yard's lights as glows even where real lights would draw (the card's `lights`); the default is real where the theme and the backend can. */
  lights?: 'real' | 'glow';
  /** False leaves the lawn's grass tufts out (Foto's full view). Default true. */
  tufts?: boolean;
  /** 'studio' draws the house alone on a white base in soft studio light, always as Päris (a lit theme's), with no lot, trees or yard and the sun's clock not moving it; the default is the garden. */
  stage?: 'garden' | 'studio';
  /** The surroundings layer to draw, in place of the model's own. */
  surroundings?: HouseModel['surroundings'];
  /** A room's name on its marker chip and label, by id; the model's own name when it answers nothing. */
  labels?: (roomId: string) => string | undefined;
  /** What the no-graphics message says when neither WebGPU nor WebGL2 starts. */
  noWebGL?: string;
  /** Accepted and ignored: v2 draws its own contact shadows (v1's screen-space occlusion pass). */
  ao?: unknown;
  /** Accepted and ignored: v2 reads no bake (v1's Blender contact-shadow atlas). */
  bake?: unknown;
  /** False skips the warm-up: the compile of the future group and the fades and one draw of every batch (to measure what it saves). Default true. */
  warmUp?: boolean;
  /** Turns the adaptive pixel ratio off: the device's ratio, capped at 2. */
  governor?: boolean;
  /** Enables GPU timestamp queries on the renderer (for measurement). */
  trackTimestamp?: boolean;
  /** Three.js ClusteredLighting: on by default where WebGPU draws real lights (ADR-002 point 4); true or false forces it. */
  clustered?: boolean;
  /** Dev-only measurement hook: pads real lights up to this count at the anchors' positions. */
  padLights?: number;
  /**
   * How far the mount has got, 0..1, as the stages it really runs (graphics, Foto's files, the scene build, the shader compiles, the warm draw) share it
   * by expected time: never down, 1 just before `onFirstFrame`, and never after `createViewer` throws or the no-graphics viewer returns (that one reports 1 once).
   */
  onProgress?: (done: number) => void;
  onFirstFrame?: () => void;
  onIdle?: () => void;
  onTap?: (tap: Tap) => void;
  onQuality?: (level: Level) => void;
  onMarker?: (id: string) => void;
  /** A room tapped (its id), or null for a tap on nothing. */
  onRoom?: (id: string | null) => void;
  /** A future item tapped (its id). */
  onFeature?: (id: string) => void;
  /** The car tapped. */
  onCar?: () => void;
  /** Foto's textures and models are in (the first frame is drawn right after). */
  onLook?: () => void;
  /** The storey view changed: the mode and the storey shown (null with the roof on). */
  onMode?: (mode: 'roof' | 'open', level: number | null) => void;
  /** The sun moved (`setSun`, `setTime`, the minute tick): null when there is no place. */
  onSun?: (sun: SunNow | null) => void;
  /** The view is at home (the home camera, the roof on, no room focused) or left it: where a picture may stand in for the live scene. */
  onHome?: (home: boolean) => void;
  /** Something that a still picture would hide moves or lights (the car driving, a door's glow, the pergola light on): the live scene must show. */
  onBusy?: (busy: boolean) => void;
}

/** What the viewer does, live or failed (a failed one does nothing). */
export interface ViewerApi {
  /** True when neither WebGPU nor WebGL2 started: every method does nothing and `message` shows in the place. */
  readonly failed: boolean;
  /** The groups the scene has, and whether each is on; one that a baked set holds is on for good. */
  layers(): { id: LayerChoice; on: boolean }[];
  setLayer(id: LayerChoice, on: boolean): void;
  /** The car: out of sight, parked, or driving in through the gate (parked with reduced motion or its layer off); a model without a car ignores it. */
  setCar(state: 'away' | 'parked' | 'arrive'): void;
  carState(): 'away' | 'parked' | 'driving';
  /** The car's place on the view in CSS pixels, or null when it is away, off, or behind the camera. */
  carScreen(): { x: number; y: number } | null;
  setLevel(k: number | null, instant?: boolean): void;
  setMode(mode: 'open' | 'roof', instant?: boolean): void;
  mode(): 'open' | 'roof';
  /** The storey seen from inside, or null with the roof on. */
  level(): number | null;
  /** The storeys, ground first by index, with the picker's name for each. */
  storeys(): { index: number; name: string }[];
  /** The camera now: `options.view` takes it back. */
  view(): ViewState;
  /** The real sun at a place (v1's `setSun`): its direction and altitude follow the clock, once a minute, until `setTime` fixes it; null gives the fixed sun back. */
  setSun(place: SunPlace | null): void;
  /** The sun now, or null without a place. */
  sun(): SunNow | null;
  /** How far into the night the view is drawn, 0 by day to 1: what words laid over it take their colour by. */
  night(): number;
  /** The sun's altitude in degrees, on a fixed azimuth (the dev pages and the pictures), ignoring any place. */
  setSunAltitude(altitude: number): void;
  /** Fixes the time the sun is read at, or null for the clock. */
  setTime(at: Date | number | string | null): void;
  /** The time the sun is read at: the fixed one, else now. */
  time(): Date;
  /** Shows a season's foliage ('auto' follows the date) and, in Foto, its sky (winter: the overcast panorama, the dusk at 0 degrees; `setSky` overrides the weather); a theme without seasonal parts draws the same. */
  setSeason(season: SeasonChoice): void;
  /** The season shown now. */
  season(): Season;
  /** Foto's weather (v1's `setSky`): 'clear' or 'overcast', or null for the season's; the overcast panorama is fetched when it first shows. */
  setSky(sky: Weather | null): void;
  setMarkers(list: readonly OverlayMarker[]): void;
  setRoomChips(list: readonly OverlayChip[] | null): void;
  /** Selects a room floor or marker by id, or clears the selection with null (v1 setSelection). */
  setSelection(id: string | null): void;
  /** Moves the camera in on a room (0.6 s, at once with reduced motion), selects its floor and shows all its markers; null returns to the overview with the camera kept. */
  focusRoom(id: string | null): void;
  /** Says what covers the view's edges: the home view, a flight's goal and a focused room stand in the part left free. A view at its place or in a room is framed again at once, one on its way is sent on; one the user moved keeps its place, its centre eased over. */
  setInset(inset: Inset): void;
  /** Flies the camera to a place, or 'home', out of any room's focus; `inset` replaces the inset on the way. A flight sent elsewhere turns without stopping, a touch ends it, and it is at once with reduced motion or `instant`. */
  flyTo(to: 'home' | FlightGoal, options?: { inset?: Inset; instant?: boolean }): void;
  /** Draws a dotted line through these points (model metres), a dot at the last, while the roof is lifted; null takes it away. */
  setTrail(points: readonly (readonly [number, number, number])[] | null): void;
  /** What a tap at CSS pixel (x, y) of the view would do. */
  pick(x: number, y: number): Tap;
  /** Back to the home view (and out of a room's focus). */
  reset(): void;
  /** The home view's camera for the current size, the one `reset()` goes to, or null when failed. */
  homeCamera(): HomeCameraInfo | null;
  /** The view as a PNG data URL, at most `width` pixels wide, drawn and read back in this call; null when nothing is drawn yet or the read fails. */
  snapshot(width: number): string | null;
  /** Shows a picture over the live scene (crossfaded in, the scene stops drawing under it), or null takes it away; resolves true when it is shown (or gone), false when it failed or was replaced. */
  setPicture(url: string | null): Promise<boolean>;
  /** Whether something a still picture would hide is moving or lit now (`onBusy`'s state). */
  busy(): boolean;
  invalidate(): void;
  resize(): void;
  /** The level the governor holds now, and the median frame time it measures, ms. */
  quality(): { level: Level | null; frameMs: number };
  dispose(): void;
}

/** A viewer drawing a house: the renderer and the scene beside the API. */
export interface LiveViewer extends ViewerApi {
  readonly failed: false;
  readonly renderer: WebGPURenderer;
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly scene: Scene;
  readonly assembled: AssembledScene;
  readonly compiled: CompiledScene;
  readonly model: HouseModel;
  readonly lights: LightRig;
  readonly levels: Levels;
  readonly governor: Governor | null;
  /** 'WebGPU' or 'WebGL2'. */
  readonly backend: string;
}

/** What `createViewer` gives where neither backend starts: the same methods, all doing nothing. */
export interface FailedViewer extends ViewerApi {
  readonly failed: true;
}

export type Viewer = LiveViewer | FailedViewer;

const FOV = 38, POLAR_CAP = 1.38, SCENE_ROOM = 5;

/** What a theme's name alone settles, before it loads: files to fetch, the lens, real lights at night and whether it is cheap enough to draw at its sharpest from the start. */
const LOOKS: Record<ThemeName, { files: boolean; fov: number; realLights: boolean; sharp: boolean }> = {
  simple: { files: false, fov: FOV, realLights: false, sharp: false },
  real: { files: false, fov: FOV, realLights: true, sharp: false },
  photo: { files: true, fov: FOV, realLights: true, sharp: false },
  // looked at as a model on a table, from farther off through a longer lens
  baked: { files: true, fov: 21, realLights: false, sharp: true },
};

async function themeOf(name: ThemeName, o: ViewerOptions, renderer: WebGPURenderer, overcast: boolean, first: BakedLoad['first'], onFile: ((settled: number, total: number) => void) | undefined): Promise<Theme> {
  if (name === 'simple') return new SimpleTheme();
  if (name === 'real') return new RealTheme();
  if (!o.assets) throw new Error(`the ${name} theme needs options.assets, its assets base URL`);
  if (name === 'baked') {
    if (!o.baked) throw new Error('the baked theme needs options.baked, its set');
    return BakedTheme.load(o.baked, { renderer, transcoder: `${o.assets.replace(/\/?$/, '/')}basis/`, first, ...(onFile && { onFile }) });
  }
  return PhotoTheme.load(o.assets, { quality: o.quality ?? 'high', renderer, skies: overcast ? ['day', 'dusk', 'overcast'] : ['day', 'dusk'], ...(onFile && { onFile }) });
}

const FOCUS_SPAN = 7, FOCUS_RESPONSE = 0.55, FLY_RESPONSE = 0.9, PICTURE_FADE_MS = 1000, SUN_TICK_MS = 60_000;
const CSS = `.h3d-picture { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; pointer-events: none; transition: opacity ${PICTURE_FADE_MS}ms ease; }
.h3d-picture.on { opacity: 1; }
@media (prefers-reduced-motion: reduce) { .h3d-picture { transition: none; } }
.h3d-fallback { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px; text-align: center; color: #8a9bc2; font: 14px/1.4 system-ui, sans-serif; }`;

const noop = (): void => undefined;
/** The viewer of a device that draws nothing: the message in place of the scene, every method doing nothing. */
function failedViewer(el: HTMLElement, message: string): FailedViewer {
  const style = document.createElement('style');
  style.textContent = CSS;
  const box = document.createElement('div');
  box.className = 'h3d-fallback';
  box.textContent = message;
  el.append(style, box);
  return {
    failed: true, layers: () => [], setLayer: noop, setCar: noop, carState: () => 'away', carScreen: () => null, setLevel: noop, setMode: noop, mode: () => 'roof', level: () => null, storeys: () => [],
    view: () => ({ position: [0, 0, 0], target: [0, 0, 0] }), setSun: noop, sun: () => null, night: () => 0, setSunAltitude: noop, setTime: noop, time: () => new Date(), setSeason: noop, season: () => 'summer', setSky: noop,
    setMarkers: noop, setRoomChips: noop, setSelection: noop, focusRoom: noop, setInset: noop, flyTo: noop, setTrail: noop, pick: () => ({ none: true }), reset: noop, homeCamera: () => null, snapshot: () => null, setPicture: () => Promise.resolve(false),
    busy: () => false, invalidate: noop, resize: noop, quality: () => ({ level: null, frameMs: 0 }),
    dispose() {
      style.remove();
      box.remove();
    },
  };
}

/**
 * Mounts a viewer on `el` (a positioned element with a size) for a model (or its Markdown text). Where neither WebGPU nor WebGL2
 * starts it returns a `failed` viewer that shows `options.noWebGL` and does nothing.
 */
export async function createViewer(el: HTMLElement, source: HouseModel | string, options: ViewerOptions = {}): Promise<Viewer> {
  const progress = createProgress(options.onProgress), started: { renderer?: WebGPURenderer } = {};
  try {
    return await mountViewer(el, source, options, progress, started);
  } catch (e) {
    progress.stop();
    // the element is free for another try, as a caller whose baked set is missing makes with Foto
    started.renderer?.domElement.remove();
    void started.renderer?.dispose();
    throw e;
  }
}

async function mountViewer(el: HTMLElement, source: HouseModel | string, options: ViewerOptions, progress: ProgressTracker, started: { renderer?: WebGPURenderer }): Promise<Viewer> {
  const loaded = typeof source === 'string' ? loadModel(source) : source;
  const seen: HouseModel = options.surroundings ? { ...loaded, surroundings: options.surroundings } : loaded;
  const studio = options.stage === 'studio' && (options.theme ?? 'real') !== 'simple';
  // the studio is Päris's in every lit theme
  const themeName: ThemeName = studio ? 'real' : (options.theme ?? 'real');
  const look = LOOKS[themeName];
  const model: HouseModel = { ...seen };
  const reduceMotion = options.reduceMotion ?? false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const hint: QualityHint = { cores: nav.hardwareConcurrency, ...(nav.deviceMemory !== undefined && { memory: nav.deviceMemory }), coarse: matchMedia('(pointer: coarse)').matches, mobile: /Android|iPhone|iPad|Mobile/i.test(nav.userAgent) };
  const deviceRatio = devicePixelRatio || 1;
  const adaptive = options.governor !== false;
  const governor = !adaptive ? null : look.sharp ? sharpGovernor(deviceRatio, hint, (ratio) => fitRatio(ratio, deviceRatio, size[0], size[1])) : new Governor({ deviceRatio, startIndex: startLevel(deviceRatio, hint).index });
  let level: Level | null = governor ? governor.level : null;

  // the stages this mount runs (progress.ts); whether the scene has season batches is a guess until it is compiled
  const warm = options.warmUp !== false;
  const stagesFor = (seasonal: boolean): void => progress.plan(mountStages({ theme: themeName, files: look.files, studio, warm, seasonal }));
  stagesFor(themeName !== 'simple' && !studio);
  progress.begin('graphics');
  let renderer: WebGPURenderer;
  try {
    renderer = new WebGPURenderer({
      antialias: true,
      forceWebGL: options.forceWebGL === true || !('gpu' in navigator),
      trackTimestamp: options.trackTimestamp === true,
    });
    await renderer.init();
  } catch (e) {
    console.warn('house3d: no graphics', e);
    progress.finish();
    return failedViewer(el, options.noWebGL ?? 'See seade ei toeta WebGL-i, mistõttu 3D-vaadet ei saa näidata.');
  }
  progress.end('graphics');
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  const webgl2 = backend === 'WebGL2';
  /** Sizes the canvas for a view of this size, its pixels by the level. */
  const setSize = (w: number, h: number): void => {
    renderer.setPixelRatio(fitRatio(level ? level.pixelRatio : Math.min(deviceRatio, 2), deviceRatio, w, h));
    renderer.setSize(w, h, false);
  };
  setSize(el.clientWidth || 1, el.clientHeight || 1);
  Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' });
  el.append(renderer.domElement);
  started.renderer = renderer;

  // the season is settled before the theme loads, so winter's overcast panorama is fetched with the others and summer's never is
  const season0 = seasonOf(options.off?.includes('winter') ? 'summer' : (options.season ?? 'auto'));
  const { fov } = look, reach = Math.tan((FOV * Math.PI) / 360) / Math.tan((fov * Math.PI) / 360);
  const opensAt = options.level ?? (options.mode === 'open' ? 0 : null);
  let weather: Weather | null = options.weather ?? null, disposed = false;
  progress.begin('files');
  const theme = await themeOf(themeName, options, renderer, needsOvercast(season0 === 'winter', weather), { night: (season) => bakedNight(options.sun ?? SKY_ALT.day, season === 'winter') > 0.5, open: opensAt !== null }, !options.onProgress ? undefined : (settled, total) => {
    if (total === 0) progress.drop('files');
    else progress.set('files', settled / total);
  });
  progress.end('files');
  // no tap or switch meets what a bake does not hold; the neighbours it holds take no tap, its future items take theirs
  // and light their own lamps
  const held: readonly GroupId[] | undefined = theme.holds;
  if (held) {
    delete model.surroundings;
    if (!held.includes('future')) delete model.future;
  }
  // a bake has the one season it was made in
  const only = theme.season;
  progress.begin('build');
  const compiled = compileScene(model, { ...theme.compile, ...(options.tufts === false && { tufts: false }), ...(studio && { stage: 'studio' as const }) });
  const assembled = assembleScene(compiled, theme);
  // the season's second compile runs only for a scene with season batches: now it is known
  const seasonal = !only && compiled.batches.some((b) => b.season);
  stagesFor(seasonal);
  assembled.setSeason(only ?? season0);
  const scene = new Scene();
  scene.add(assembled.root);
  const lit = theme instanceof LitTheme || theme instanceof PhotoTheme;

  const { frame } = modelFrame(model), E = frame.E;
  const box = homeBox(model);
  let homeFrame: HomeBox = [box[0], box[1], box[2], box[3], box[4]];
  const camera = new PerspectiveCamera(fov, 1, NEAR, Math.max(500, frame.ext * 10) * reach);
  // with room for what a lifting roof, falling snow and the car on its way in add to the scene at rest
  const sceneBox = new Box3().setFromObject(assembled.root).expandByScalar(SCENE_ROOM);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !reduceMotion;
  controls.dampingFactor = 0.08;
  controls.minDistance = 8 * E;
  controls.maxDistance = 130 * E * reach;
  controls.maxPolarAngle = POLAR_CAP;

  const radius = frame.ext * 0.7, mid = new Vector3(frame.lotCx, 2, frame.lotCz);
  const stage: StudioRig | null = studio && compiled.studio ? createStudioRig(renderer, scene, compiled, level ? level.shadowMap : 2048) : null;
  const rig: Rig = stage ?? (theme instanceof BakedTheme ? createBakedRig(renderer, scene, theme, box[4]) : createRig(renderer, scene, { theme, mid, radius, lotBox: frame.lotBox, shadowMap: level ? level.shadowMap : 2048 }));
  if (rig.homeFrame) homeFrame = rig.homeFrame;

  // real lights: Foto and Paris on WebGPU at the high tier only; elsewhere the glows are the night look
  const padLights = options.padLights !== undefined && options.padLights > 0 ? Math.floor(options.padLights) : undefined;
  const realLights = look.realLights && !stage && options.quality !== 'low' && options.lights !== 'glow' && (!webgl2 || padLights !== undefined);
  let anchors = compiled.anchors;
  if (padLights && anchors.length > 0 && anchors.length < padLights) {
    const padded = [...anchors];
    for (let i = padded.length; i < padLights; i++) {
      const base = anchors[i % anchors.length]!;
      const ring = Math.floor(i / anchors.length);
      const a = (i * Math.PI * 2) / padLights;
      padded.push({
        ...base,
        group: 'static',
        position: [base.position[0] + Math.cos(a) * (1.2 + ring), base.position[1], base.position[2] + Math.sin(a) * (1.2 + ring)],
      });
    }
    anchors = padded;
  }
  const maxLights = padLights ?? MAX_LIGHTS;
  const lights = createLightRig(anchors, { real: realLights, max: maxLights });
  // sized to the rig: the library's defaults (1024 lights, 64 per cluster) cost memory and compute per frame
  if (options.clustered ?? (backend === 'WebGPU' && realLights)) renderer.lighting = new ClusteredLighting(maxLights, 32, 24, Math.max(4, maxLights));
  scene.add(lights.root);

  const levels = new Levels(assembled, compiled.bands, options.level !== undefined ? options.level : options.mode === 'open' ? Math.max(0, compiled.bands - 1) : null);
  const layerOn = new Map<GroupLayer, boolean>(GROUP_IDS.filter((g) => !GROUPS_OFF_LIST.includes(g) && !(held && g === 'fans') && compiled.groups.includes(g)).map((g): [GroupLayer, boolean] => [g as GroupLayer, g !== 'fans']));
  // winter is the season, drawn by a lit theme; Simple has no winter part
  const hasWinter = lit && !only && compiled.batches.some((b) => b.season === 'winter');
  for (const id of options.off ?? []) if (id !== 'markers' && id !== 'winter' && layerOn.has(id)) layerOn.set(id, false);
  // what is in a bake's pictures stays, whatever `off` says
  for (const id of held ?? []) layerOn.set(id as GroupLayer, true);
  let sunAlt = options.sun ?? SKY_ALT.day, night = 0;
  let markersOn = options.off?.includes('markers') !== true;

  let snow: Snowfall | null = null;
  // Foto's overcast panorama, when winter or the weather first makes it reachable after the theme loaded: the flat haze
  // is drawn until it arrives, then the sun is applied again
  let overcastLoading = false;
  function wantOvercast(): void {
    if (!(theme instanceof PhotoTheme) || overcastLoading || theme.hasSky('overcast') || !needsOvercast(assembled.season === 'winter', weather)) return;
    overcastLoading = true;
    void loadOvercastLate(theme, renderer, needsOvercast(assembled.season === 'winter', weather), () => {
      if (disposed) return;
      applySun(sunAlt);
      invalidate();
    }).finally(() => { overcastLoading = false; });
  }
  // the sun's direction when a place gives one; null is the fixed azimuth
  let sunDir: Vec3 | null = null;
  let place: SunPlace | null = null, sunTime: Date | null = null, sunNow: SunNow | null = null;
  function applySun(alt: number, dir: Vec3 | null = sunDir): void {
    sunAlt = alt;
    sunDir = dir;
    night = rig.apply(alt, { winter: assembled.season === 'winter', weather, dir });
    wantOvercast();
    lights.setNight(night);
    snow?.setNight(night);
  }
  applySun(sunAlt);
  // the real sun: a place and a time give the altitude and the direction; the minute tick follows the clock while the time is not fixed
  function updateSun(): void {
    if (place) {
      sunNow = sunAt(place, sunTime ? new Date(sunTime) : new Date());
      applySun(sunNow.alt, sunNow.dir);
    } else {
      sunNow = null;
      applySun(sunAlt, null);
    }
    options.onSun?.(sunNow);
    invalidate();
  }
  layerOn.forEach((on, id) => { if (!on) { assembled.setGroup(id, false); lights.setGroup(id, false); } });

  // the car and the drive gate; falling snow
  const carRig = model.car && compiled.movers.some((m) => m.id === 'car') ? new CarRig(model, compiled, assembled) : null;
  carRig?.setLot(frame.lotCx, frame.lotCz);
  carRig?.setCar(options.car ?? 'away', reduceMotion);
  if (carRig && layerOn.get('car') === false) carRig.setOn(false);
  if (options.snowfall && lit && !reduceMotion && !(theme instanceof BakedTheme && theme.snowless)) {
    snow = createSnowfall(frame.lotBox);
    snow.setNight(night);
    scene.add(snow.mesh);
  }
  const winterOn = (): boolean => (hasWinter || only !== undefined) && assembled.season === 'winter';
  const syncSnow = (): void => { if (snow) snow.mesh.visible = winterOn(); };
  syncSnow();
  // the roof's icicles hang with the roof, and the cut walls' caps show while the band over the cut is lifted
  let iciclesShown: boolean | null = null;
  const capsShown: (boolean | null)[] = Array.from({ length: compiled.bands }, () => null);
  function bandStates(): void {
    const roofOn = levels.fade(compiled.bands - 1) > 0.99;
    if (roofOn !== iciclesShown) { iciclesShown = roofOn; assembled.setGroup('icicles', roofOn); }
    // storey s's cut caps sit in its own band and show while the band over its cut (v1 bands.above) is lifted
    for (let k = 0; k < compiled.bands; k++) {
      const show = levels.fade(Math.max(0, Math.min(k, compiled.bands - 1))) <= 0.99, own = k <= 0 ? GROUND_BAND : Math.min(k, compiled.bands) - 1;
      if (show !== capsShown[k]) { capsShown[k] = show; assembled.setCuts(own, show); }
    }
  }
  bandStates();

  // the overlay: markers and room chips over the canvas
  const rooms = model.rooms ?? [];
  const roomById = Object.fromEntries(rooms.map((r) => [r.id, r]));
  const roomTints = new RoomTints(rooms, theme);
  const roomStoreys = storeysOf(model);
  const glowDrivers = new GlowDrivers(compiled.drivers, compiled.doors, model, roomStoreys, theme, (b) => levels.fade(b));
  const doorAlerts = new DoorAlerts(compiled.doors, (ref) => glowDrivers.doorLevel(ref), theme instanceof SimpleTheme);
  scene.add(doorAlerts.root);
  let selection: string | null = null, focus: string | null = null;
  const shownBand = (): number | undefined => (levels.level === null ? undefined : levels.level <= 0 ? GROUND_BAND : levels.level - 1);
  const overlayDeps: OverlayDeps = {
    camera, width: () => el.clientWidth, height: () => el.clientHeight, rooms, roomById, narrowBelow: options.narrowBelow ?? 420, icon: (name) => icon(name ?? 'info'),
    options: { labels: options.labels, onMarker: options.onMarker, onRoom: options.onRoom }, reduceMotion,
    roofFade: () => levels.fade(compiled.bands - 1), mode: () => levels.mode, selection: () => selection, focus: () => focus, markersOn: () => markersOn,
    invalidate: () => invalidate(), shown: () => levels.level ?? roomStoreys.ground, ground: roomStoreys.ground, ghost: (id) => glowDrivers.ghost(id),
    storeyOf: (room) => levelOf(room, roomStoreys), floorOf: (room) => roomStoreys.list[levelOf(room, roomStoreys)]?.floor ?? 0,
  } as OverlayDeps;
  // the overlay's host sits over the canvas and takes no pointer, so a drag that starts on a marker orbits
  const style = document.createElement('style');
  style.textContent = `${OVERLAY_STYLE}\n${TRAIL_STYLE}\n${CSS}`;
  const host = document.createElement('div');
  host.className = 'h3d-overlay';
  el.append(style, host);
  const overlay: Overlay = createOverlay(host as unknown as OverlayElement, overlayDeps);
  const trail = createTrail(host);

  // frame loop: on demand
  let last: number | null = null, first = true, userMoved = false;
  const times: number[] = [];
  const loop = frameLoop(tick, () => {
    last = null;
    options.onIdle?.();
  });
  const invalidate = (): void => loop.invalidate();

  // the picture over the scene, and what tells a consumer when it may stand in for it
  let pictureUrl: string | null = null, pictureOn = false, pending: Promise<boolean> | null = null, atHome = false, busy = false;
  const pictures: HTMLImageElement[] = [];
  const dropPicture = (img: HTMLImageElement): void => {
    img.classList.remove('on');
    setTimeout(() => img.remove(), reduceMotion ? 0 : PICTURE_FADE_MS);
    const i = pictures.indexOf(img);
    if (i >= 0) pictures.splice(i, 1);
  };
  function setPicture(url: string | null): Promise<boolean> {
    if (!url) {
      if (pictureUrl === null) return Promise.resolve(true);
      pictureUrl = null;
      pending = null;
      pictureOn = false;
      pictures.slice().forEach(dropPicture);
      invalidate();
      return Promise.resolve(true);
    }
    if (url === pictureUrl) return pending ?? Promise.resolve(pictureOn);
    pictureUrl = url;
    const img = document.createElement('img');
    img.className = 'h3d-picture';
    img.alt = '';
    img.src = url;
    el.insertBefore(img, host);
    pictures.push(img);
    const shown: Promise<boolean> = img.decode().then(
      () => {
        if (pending === shown) pending = null;
        if (pictureUrl !== url || disposed) {
          dropPicture(img);
          return false;
        }
        pictureOn = true;
        img.classList.add('on');
        pictures.filter((o) => o !== img).forEach(dropPicture);
        return true;
      },
      () => {
        if (pending === shown) pending = null;
        dropPicture(img);
        if (pictureUrl === url) void setPicture(null);
        return false;
      },
    );
    pending = shown;
    return shown;
  }
  const busyNow = (): boolean => carRig?.state === 'driving' || glowDrivers.lit();
  // each frame, before the loop may stop, so a consumer that drops the picture on a change gets this frame drawn
  function report(): void {
    const h = !userMoved && !flight && goal === null && levels.level === null && focus === null;
    if (h !== atHome) {
      atHome = h;
      options.onHome?.(h);
    }
    const b = busyNow();
    if (b !== busy) {
      busy = b;
      options.onBusy?.(b);
    }
  }

  // the camera's flight, the place it stands at while the user has not moved it (null is home) or the room it looks into, and what covers the view
  let flight: Flight | null = null, goal: FlightGoal | null = null, room: { box: HomeBox; dir: Vector3 } | null = null, inset: Inset = options.inset ?? {}, shift: readonly [number, number] = [0, 0];
  // whether the camera's move under way is the viewer's own
  let ours = false;
  function setPose(p: Pose): void {
    shift = p.shift;
    shiftCentre(camera, size[0], size[1], shift);
    controls.target.fromArray(p.target);
    camera.position.copy(controls.target).addScaledVector(dirOf(p.az, p.el), p.dist);
  }
  function fly(to: Pose, response: number, instant = reduceMotion): void {
    if (instant) {
      flight = null;
      ours = true;
      // what is left of a flick would turn the camera off its place
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = !reduceMotion;
      setPose(to);
      controls.update();
      ours = false;
      refitFog();
    } else if (flight) flight.aim(to, response);
    else flight = new Flight(poseOf(camera.position, controls.target, shift), to, response);
    invalidate();
  }
  /** The user took the camera: it stays where they leave it, and only its centre goes on to the free part's. */
  function takeOver(): void {
    userMoved = true;
    room = null;
    const to = free().shift;
    flight = Math.hypot(to[0] - shift[0], to[1] - shift[1]) < 0.05 ? null : new Flight(poseOf(camera.position, controls.target, shift), { ...poseOf(camera.position, controls.target, shift), shift: to }, FOCUS_RESPONSE);
  }
  function tick(now: number): boolean {
    const { dt, k } = frameStep(now, last, reduceMotion);
    last = now;
    let moving = false;
    const flew = flight !== null;
    if (flight) {
      const f = flight.step(dt);
      if (userMoved) shiftCentre(camera, size[0], size[1], (shift = f.pose.shift));
      else setPose(f.pose);
      if (f.done) flight = null;
      moving = true;
    }
    ours = flew;
    if (syncCamera(controls, camera)) moving = true;
    fitNear(camera, sceneBox);
    ours = false;
    if (levels.update(k)) moving = true;
    bandStates();
    if (carRig?.update(dt)) moving = true;
    if (snow?.mesh.visible) moving = true;
    if (roomTints.update(k, night)) moving = true;
    if (glowDrivers.update(dt, k, night)) moving = true;
    lights.setPergola(glowDrivers.pergolaLight());
    doorAlerts.update();
    if (overlay.frame(dt)) moving = true;
    trail.frame(camera, el.clientWidth, el.clientHeight, Math.max(0, 1 - levels.fade(compiled.bands - 1) * 1.6));
    if (governor && dt > 0) {
      const next = governor.update(dt * 1000);
      times.push(dt * 1000);
      if (times.length > 30) times.shift();
      if (next) applyLevel(next);
    }
    report();
    // a picture covers the scene: it is not drawn under it (the first frame is, and starts the look's loading)
    if (!pictureOn || first) void renderer.render(scene, camera);
    if (first) {
      first = false;
      progress.finish();
      options.onFirstFrame?.();
      void theme.afterFirstFrame?.(() => { if (!disposed) invalidate(); }).catch((e: unknown) => console.warn('house3d: the theme\'s later files', e));
    }
    return moving;
  }
  function applyLevel(next: Level): void {
    level = next;
    setSize(size[0], size[1]);
    if (lit) rig.setShadowMap(next.shadowMap);
    lights.setEnabled(next.lights);
    options.onQuality?.(next);
    invalidate();
  }
  // Simple's fog follows the orbit (v1 fitFog), a lit style's the lot
  const refitFog = (): void => rig.fitFog(camera.position, undefined, { target: controls.target, home: home.position.distanceTo(home.target) });
  controls.addEventListener('change', () => {
    refitFog();
    invalidate();
  });

  // size: a ResizeObserver that ignores 1 px sizes (a layout pass in flight)
  const homeMargin = Number.isFinite(options.homeMargin) ? Math.min(0.4, Math.max(0, options.homeMargin as number)) : 0.15;
  const limits = [controls.minDistance, controls.maxDistance] as const;
  // the last real size: a hidden view keeps it
  let size: [number, number] = [el.clientWidth || 1, el.clientHeight || 1];
  const free = (): FreeFrame => freeFrame(size[0], size[1], inset, fov);
  const homeFor = (): ReturnType<typeof homeCamera> => { const f = free(); return homeCamera(homeFrame, f.aspect, f.fov, homeMargin, limits); };
  let home = homeCamera(homeFrame, 1, fov, homeMargin, limits);
  const placePose = (): Pose => (room ? framePose(room.box, room.dir, free(), 0.15, limits) : goalPose(goal, homeFrame, free(), homeMargin, limits, Math.PI / 2 - POLAR_CAP));
  /** The camera to its place for the size and the inset now: at once, or as a flight; one on its way is sent there. */
  function toPlace(instant = !flight): void {
    home = homeFor();
    fly(placePose(), room ? FOCUS_RESPONSE : FLY_RESPONSE, instant || reduceMotion);
  }
  const startView = options.view;
  function resize(): void {
    const w = el.clientWidth, h = el.clientHeight;
    if (w <= 1 || h <= 1) return;
    size = [w, h];
    setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    overlay.resized(w < 420);
    if (!framed) {
      framed = true;
      if (startView) {
        userMoved = true;
        shift = free().shift;
        controls.target.fromArray(startView.target);
        camera.position.fromArray(startView.position);
        shiftCentre(camera, w, h, shift);
        controls.update();
        refitFog();
        invalidate();
      } else toPlace();
    } else if (!userMoved) toPlace();
    else {
      flight = null;
      shift = free().shift;
      shiftCentre(camera, w, h, shift);
      invalidate();
    }
  }
  let framed = false;
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  controls.addEventListener('start', () => {
    if (flight && !userMoved) takeOver();
  });
  // a tap leaves the view at its place; a drag, and what is left of a flick, moves it
  controls.addEventListener('change', () => {
    if (ours || flight || first || userMoved) return;
    userMoved = true;
    room = null;
  });
  resize();

  // taps: a pointer that stays within 6 px of where it went down
  const ray = new Raycaster(), ndc = new Vector2();
  ray.layers.enable(PICK_LAYER);
  let down: [number, number] | null = null;
  const canvas = renderer.domElement;
  const local = (ev: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  };
  // a future item in a house room takes no tap while the roof is on
  const items = model.future?.items ?? [];
  const indoor = new Set<number>();
  items.forEach((it, i) => {
    const at = it.pos as readonly number[] | undefined;
    if (Array.isArray(at) && rooms.some((r) => levelOf(r, roomStoreys) === roomStoreys.ground && r.floor !== 'paving' && inRects(r.rects, [at[0] as number, at[1] as number]))) indoor.add(i);
  });
  /** The focused room is also the selected one. */
  function setFocus(id: string | null | undefined): void {
    focus = id ?? null;
    selection = focus;
    roomTints.setSelection(focus);
    overlay.rerender();
  }
  function pick(x: number, y: number): Tap {
    const r = canvas.getBoundingClientRect();
    ndc.set((x / (r.width || 1)) * 2 - 1, -(y / (r.height || 1)) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const room = levels.level === null ? null : pickRoom(assembled.root, ray, shownBand());
    // the car's body, not a box round it (it shows only while it is in the scene)
    let car = false;
    if (carRig && carRig.state !== 'away' && layerOn.get('car') !== false) {
      const meshes: Mesh[] = [];
      assembled.root.traverse((o) => { if ((o as Mesh).isMesh && o.userData.mover === 'car' && o.userData.class !== undefined && o.visible) meshes.push(o as Mesh); });
      car = carWins(assembled.root, ray, meshes);
    }
    const f = layerOn.get('future') === false ? null : pickFeature(assembled.root, ray, levels.level === null ? indoor : undefined);
    const feature = f === null ? undefined : items[f]?.id;
    return tapAction(overlay.at({ clientX: x + r.left, clientY: y + r.top }), car ? { car: true } : feature !== undefined ? { feature } : room === null ? null : { room });
  }
  const onDown = (ev: PointerEvent): void => { down = local(ev); };
  const onMove = (ev: PointerEvent): void => {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    const mk = down ? null : overlay.at(ev);
    overlay.hover(mk);
    let room: number | null = null;
    if (!mk && levels.level !== null) {
      const [x, y] = local(ev);
      const r = canvas.getBoundingClientRect();
      ndc.set((x / (r.width || 1)) * 2 - 1, -(y / (r.height || 1)) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      room = pickRoom(assembled.root, ray, shownBand());
    }
    if (roomTints.setHover(room)) invalidate();
    canvas.style.cursor = mk || room !== null ? 'pointer' : '';
  };
  const onLeave = (): void => {
    overlay.hover(null);
    if (roomTints.setHover(null)) invalidate();
    canvas.style.cursor = '';
  };
  const onWheel = (): void => { if (!userMoved) takeOver(); };
  const onUp = (ev: PointerEvent): void => {
    const d = down, up = local(ev);
    down = null;
    if (!d || !isTap(d, up)) return;
    const tap = pick(up[0], up[1]);
    options.onTap?.(tap);
    if ('marker' in tap) options.onMarker?.(tap.marker);
    else if ('car' in tap) options.onCar?.();
    else if ('feature' in tap) options.onFeature?.(tap.feature);
    else if ('room' in tap) {
      const id = typeof tap.room === 'number' ? rooms[tap.room]?.id : tap.room;
      if (id) options.onRoom?.(id);
    } else options.onRoom?.(null);
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: true });

  progress.end('build');
  // the first draw compiles the pipelines the future group and the fades would otherwise build on first use
  const futureOn = layerOn.get('future') ?? false;
  if (warm) {
    if (compiled.groups.includes('future')) assembled.setGroup('future', true);
    // the car, and the flakes, are compiled before they first show
    if (carRig && carRig.state === 'away') assembled.setGroup('car', true);
    if (snow) snow.mesh.visible = true;
    lights.setGroup('future', true);
    // Foto's overcast environment, when its panorama is in and another sky is shown
    if (theme instanceof PhotoTheme && theme.hasSky('overcast') && fotoSky(sunAlt, assembled.season === 'winter', weather) !== 'overcast') {
      theme.environment(renderer, { sky: 'overcast', sun: sunVector(sunAlt).toArray() }).dispose();
      // the haze it set is the overcast one: the sun's own sky again
      applySun(sunAlt);
    }
    // both seasons' batches, so a season switch builds no pipeline (the materials are shared, the shadow passes are not)
    if (seasonal) {
      const shown = assembled.season;
      assembled.setSeason(shown === 'summer' ? 'winter' : 'summer');
      progress.begin('compile-season');
      await renderer.compileAsync(scene, camera);
      progress.end('compile-season');
      assembled.setSeason(shown);
    }
    progress.begin('compile');
    await renderer.compileAsync(scene, camera);
    progress.end('compile');
    if (lit) {
      progress.begin('fades');
      await assembled.warmFades(() => renderer.compileAsync(scene, camera));
      progress.end('fades');
    }
  }
  if (look.files) options.onLook?.();
  updateSun();
  // compileAsync builds the pipelines, but a batch's first draw still makes its render object, uploads its buffers and
  // binds it, a stall of a frame or more when Tulevik is switched on. So one draw now, with the sun's light and sky set
  // (they change Foto's shaders), the warm-up's groups shown and every batch in it whether in view or not, through one
  // pixel that the first frame draws over
  if (warm) {
    progress.begin('draw');
    const culled: Object3D[] = [];
    scene.traverse((o) => { if ((o as Mesh).isMesh && o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    const viewport = renderer.getViewport(new Vector4()), scissor = renderer.getScissor(new Vector4()), scissorOn = renderer.getScissorTest();
    renderer.setViewport(0, 0, 1, 1);
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
    renderer.setScissorTest(scissorOn);
    renderer.setScissor(scissor);
    renderer.setViewport(viewport);
    culled.forEach((o) => { o.frustumCulled = true; });
    progress.end('draw');
  }
  if (compiled.groups.includes('future')) assembled.setGroup('future', futureOn);
  if (carRig && carRig.state === 'away') assembled.setGroup('car', false);
  syncSnow();
  lights.setGroup('future', futureOn);
  const sunTimer = setInterval(() => { if (!sunTime && place) updateSun(); }, SUN_TICK_MS);
  loop.start();

  const storeyList = roomStoreys.list.map((st) => ({ index: st.index, name: storeyName(roomStoreys, st.index, model.showcase?.level_names ?? {}) }));
  const vec = (v: Vector3): [number, number, number] => [v.x, v.y, v.z];
  const setLevelNow = (k: number | null, instant?: boolean): void => {
    const prev = levels.level;
    levels.setLevel(k, instant ?? reduceMotion);
    if (levels.level !== prev) {
      roomTints.setHover(null);
      options.onMode?.(levels.mode, levels.level);
    }
    invalidate();
  };

  const viewer: LiveViewer = {
    failed: false, renderer, camera, controls, scene, assembled, compiled, model, lights, levels, governor, backend,
    layers: () => [
      ...[...layerOn].map(([id, on]): { id: LayerChoice; on: boolean } => ({ id, on })),
      { id: 'markers' as const, on: markersOn },
      ...(hasWinter ? [{ id: 'winter' as const, on: assembled.season === 'winter' }] : []),
    ],
    setLayer(id, on) {
      if (id === 'markers') {
        markersOn = on;
        overlay.rerender();
        invalidate();
        return;
      }
      if (id === 'winter') {
        if (!hasWinter) return;
        assembled.setSeason(on ? 'winter' : 'summer');
        applySun(sunAlt);
        syncSnow();
        invalidate();
        return;
      }
      // a group the scene has not, 'static', or what is in a bake's pictures is not switchable
      if (!layerOn.has(id) || held?.includes(id)) return;
      layerOn.set(id, on);
      if (id === 'car' && carRig) carRig.setOn(on);
      else assembled.setGroup(id, on);
      lights.setGroup(id, on);
      invalidate();
    },
    setCar(state) {
      if (!carRig) return;
      carRig.setCar(state, reduceMotion);
      invalidate();
    },
    carState: () => carRig?.state ?? 'away',
    carScreen() {
      if (!carRig || carRig.state === 'away' || layerOn.get('car') === false) return null;
      const p = carRig.anchor().project(camera);
      if (p.z >= 1 || p.z <= -1) return null;
      return { x: ((p.x + 1) / 2) * el.clientWidth, y: ((1 - p.y) / 2) * el.clientHeight };
    },
    setLevel: setLevelNow,
    setMode: (mode, instant) => setLevelNow(mode === 'open' ? Math.max(0, compiled.bands - 1) : null, instant),
    mode: () => levels.mode,
    level: () => levels.level,
    storeys: () => storeyList.map((st) => ({ ...st })),
    view: () => ({ position: vec(camera.position), target: vec(controls.target) }),
    setSun(p) {
      place = p && [p.lat, p.lon, p.bearing].every(Number.isFinite) ? { lat: p.lat, lon: p.lon, bearing: p.bearing } : null;
      updateSun();
    },
    sun: () => (sunNow ? { ...sunNow, time: new Date(sunNow.time) } : null),
    night: () => night,
    setSunAltitude(alt) {
      place = null;
      sunNow = null;
      applySun(alt, null);
      options.onSun?.(null);
      invalidate();
    },
    setTime(at) {
      const t = at === null ? null : new Date(at);
      sunTime = t && Number.isFinite(t.getTime()) ? t : null;
      updateSun();
    },
    time: () => (sunTime ? new Date(sunTime) : new Date()),
    setSeason(choice) {
      assembled.setSeason(only ?? seasonOf(choice));
      // winter's sky and dusk follow the season
      applySun(sunAlt);
      syncSnow();
      invalidate();
    },
    season: () => assembled.season,
    setSky(sky) {
      weather = sky;
      applySun(sunAlt);
      invalidate();
    },
    setMarkers(list) {
      glowDrivers.setMarkers(list);
      overlay.setMarkers(list);
      roomTints.setMarkers(list);
      invalidate();
    },
    setRoomChips(list) { overlay.setRoomChips(list); invalidate(); },
    setSelection(id) {
      selection = id;
      roomTints.setSelection(id);
      overlay.rerender();
      invalidate();
    },
    focusRoom(id) {
      const r = id ? roomById[id] : undefined;
      setFocus(r ? id : null);
      if (r) {
        // a small room is framed with what is round it, at least FOCUS_SPAN across, looked into from at least 50 degrees up, from the side the camera is on now
        const [bx0, bz0, bx1, bz1] = r.rects.reduce<[number, number, number, number]>((a, [x0, z0, x1, z1]) => [Math.min(a[0], x0), Math.min(a[1], z0), Math.max(a[2], x1), Math.max(a[3], z1)], [Infinity, Infinity, -Infinity, -Infinity]);
        const span = (lo: number, hi: number): [number, number] => {
          const c = (lo + hi) / 2, half = Math.max(FOCUS_SPAN, hi - lo) / 2;
          return [c - half, c + half];
        };
        const [fx0, fx1] = span(bx0, bx1), [fz0, fz1] = span(bz0, bz1);
        const orbit = camera.position.clone().sub(controls.target);
        const flat = Math.hypot(orbit.x, orbit.z) || 1, elev = Math.max((50 * Math.PI) / 180, Math.atan2(orbit.y, flat));
        const dir = new Vector3((orbit.x / flat) * Math.cos(elev), Math.sin(elev), (orbit.z / flat) * Math.cos(elev));
        const st = roomStoreys.list[Math.min(roomStoreys.list.length - 1, Math.max(0, levelOf(r, roomStoreys)))]!;
        // a room on another storey than the one shown from inside is framed with its storey shown
        if (levels.level !== null && st.index !== levels.level) setLevelNow(st.index);
        room = { box: [fx0, fz0, fx1, fz1, st.cut, st.floor], dir };
        userMoved = false;
        toPlace(false);
      } else if (room) takeOver();
      invalidate();
    },
    setInset(next) {
      inset = next;
      if (!userMoved) return toPlace();
      home = homeFor();
      takeOver();
      invalidate();
    },
    flyTo(to, o = {}) {
      if (o.inset) inset = o.inset;
      goal = to === 'home' ? null : to;
      room = null;
      userMoved = false;
      if (focus !== null) setFocus(null);
      toPlace(!!o.instant);
    },
    setTrail(points) {
      trail.set(points);
      invalidate();
    },
    pick,
    reset() {
      userMoved = false;
      goal = null;
      room = null;
      setFocus(null);
      toPlace(true);
    },
    homeCamera() {
      const h = homeFor();
      return { position: vec(h.position), target: vec(h.target), fov: free().fov, aspect: h.aspect };
    },
    snapshot(maxWidth) {
      if (first || disposed) return null;
      try {
        // the glows that follow the night and the roof at once, if a frame has not come since they changed
        glowDrivers.update(0, 0, night);
        // and the camera may have been set down elsewhere since
        fitNear(camera, sceneBox);
        void renderer.render(scene, camera);
        const src = renderer.domElement, k = Math.min(1, maxWidth / src.width);
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(src.width * k));
        out.height = Math.max(1, Math.round(src.height * k));
        const g = out.getContext('2d');
        if (!g) return null;
        g.drawImage(src, 0, 0, out.width, out.height);
        return out.toDataURL('image/png');
      } catch {
        return null;
      }
    },
    setPicture,
    busy: busyNow,
    invalidate,
    resize,
    quality: () => ({ level, frameMs: [...times].sort((a, b) => a - b)[times.length >> 1] ?? 0 }),
    dispose() {
      disposed = true;
      progress.stop();
      clearInterval(sunTimer);
      pictures.slice().forEach((img) => img.remove());
      loop.stop();
      ro.disconnect();
      controls.dispose();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('wheel', onWheel);
      overlay.dispose();
      snow?.dispose();
      doorAlerts.dispose();
      lights.dispose();
      rig.dispose();
      assembled.dispose();
      theme.dispose();
      void renderer.dispose();
      canvas.remove();
      host.remove();
      style.remove();
    },
  };
  return viewer;
}
