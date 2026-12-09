// The runtime shell: a viewer you mount on an element. It draws a house model in Simple, Paris or Foto
// (the compiler's scene dressed by a theme), with orbit controls, a home view, the storey view, layer
// switches, the sun and the night, real night lights, markers and taps, and a quality governor that lowers
// the pixel ratio when frames run slow. Rendering is on demand: it draws while something moves or after
// `invalidate()`. The method names follow v1's `mount` result where they cost nothing (setLevel, setMode,
// setLayer, reset, resize, dispose); the API is fixed at M4.
import { PerspectiveCamera, Raycaster, Scene, Vector2, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js';
import { WebGPURenderer } from 'three/webgpu';
import { compileScene, GROUND_BAND, GROUP_IDS, type CompiledScene, type GroupId, type Season } from '../compiler/index.js';
import { homeBox, loadModel, modelFrame, storeysOf, type HouseModel } from '../core/index.js';
import { LitTheme, PhotoTheme, RealTheme, SimpleTheme, assembleScene, type AssembledScene, type Theme } from '../materials/index.js';
import { frameStep, homeCamera, isTap, syncCamera } from './frame.js';
import { GlowDrivers } from './glows.js';
import { Governor, startLevel, type Level, type QualityHint } from './governor.js';
import { Levels } from './levels.js';
import { MAX_LIGHTS, createLightRig, type LightRig } from './lights.js';
import { OVERLAY_STYLE, createOverlay, type Overlay, type OverlayChip, type OverlayDeps, type OverlayElement, type OverlayMarker } from './overlay.js';
import { pickRoom, tapAction, type Tap } from './picking.js';
import { SKY_ALT, createRig } from './rig.js';
import { RoomTints } from './rooms.js';
import { seasonOf, type SeasonChoice } from './season.js';

export type ThemeName = 'simple' | 'real' | 'photo';


export interface ViewerOptions {
  theme?: ThemeName;
  /** Foto's assets base URL (its textures, models and skies). */
  assets?: string;
  quality?: 'low' | 'high';
  /** With `sun`'s altitude unset: the day or dusk sky. */
  sky?: 'day' | 'dusk';
  /** The sun's altitude in degrees; below the horizon is night (the real lights and the glows come on). */
  sun?: number;
  /** The storey seen from inside, or null with the roof on (default). */
  level?: number | null;
  reduceMotion?: boolean;
  /** Draws through WebGL2 even where WebGPU exists (the picture tests). */
  forceWebGL?: boolean;
  /** The season a foliage theme draws (Foto: leaf cards in summer, bare crowns with twigs in winter); 'auto', the default, follows the date. */
  season?: SeasonChoice;
  /** Layers that start switched off (Tulevik is `future`). */
  off?: readonly GroupId[];
  /** False skips the warm-up compile of the future group and the fades (to measure what it saves). Default true. */
  warmUp?: boolean;
  /** Turns the adaptive pixel ratio off: the device's ratio, capped at 2. */
  governor?: boolean;
  /** Enables GPU timestamp queries on the renderer (for measurement). */
  trackTimestamp?: boolean;
  /** Three.js ClusteredLighting: on by default where WebGPU draws real lights (ADR-002 point 4); true or false forces it. */
  clustered?: boolean;
  /** Dev-only measurement hook: pads real lights up to this count at the anchors' positions. */
  padLights?: number;
  onFirstFrame?: () => void;
  onIdle?: () => void;
  onTap?: (tap: Tap) => void;
  onQuality?: (level: Level) => void;
  onMarker?: (id: string) => void;
  onRoom?: (id: string) => void;
}

export interface Viewer {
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
  /** The switchable groups the scene has, and whether each is on. */
  layers(): { id: GroupId; on: boolean }[];
  setLayer(id: GroupId, on: boolean): void;
  setLevel(k: number | null, instant?: boolean): void;
  setMode(mode: 'open' | 'roof', instant?: boolean): void;
  /** The sun's altitude in degrees; below the horizon the night lights come on. */
  setSun(altitude: number): void;
  /** Shows a season's foliage ('auto' follows the date); a theme without seasonal parts draws the same. */
  setSeason(season: SeasonChoice): void;
  /** The season shown now. */
  season(): Season;
  setMarkers(list: readonly OverlayMarker[]): void;
  setRoomChips(list: readonly OverlayChip[] | null): void;
  /** Selects a room floor or marker by id, or clears the selection with null (v1 setSelection). */
  setSelection(id: string | null): void;
  /** What a tap at CSS pixel (x, y) of the view would do. */
  pick(x: number, y: number): Tap;
  reset(): void;
  invalidate(): void;
  resize(): void;
  /** The level the governor holds now, and the median frame time it measures, ms. */
  quality(): { level: Level | null; frameMs: number };
  dispose(): void;
}

const FOV = 38, POLAR_CAP = 1.38;

async function themeOf(name: ThemeName, o: ViewerOptions, renderer: WebGPURenderer): Promise<Theme> {
  if (name === 'simple') return new SimpleTheme();
  if (name === 'real') return new RealTheme();
  if (!o.assets) throw new Error('the photo theme needs options.assets, its assets base URL');
  return PhotoTheme.load(o.assets, { quality: o.quality ?? 'high', renderer });
}

/** Mounts a viewer on `el` (a positioned element with a size) for a model (or its Markdown text). */
export async function createViewer(el: HTMLElement, source: HouseModel | string, options: ViewerOptions = {}): Promise<Viewer> {
  const model = typeof source === 'string' ? loadModel(source) : source;
  const themeName = options.theme ?? 'real';
  const reduceMotion = options.reduceMotion ?? false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const hint: QualityHint = { cores: nav.hardwareConcurrency, ...(nav.deviceMemory !== undefined && { memory: nav.deviceMemory }), coarse: matchMedia('(pointer: coarse)').matches, mobile: /Android|iPhone|iPad|Mobile/i.test(nav.userAgent) };
  const deviceRatio = devicePixelRatio || 1;
  const adaptive = options.governor !== false;
  const governor = adaptive ? new Governor({ deviceRatio, startIndex: startLevel(deviceRatio, hint).index }) : null;
  let level: Level | null = governor ? governor.level : null;

  const renderer = new WebGPURenderer({
    antialias: true,
    forceWebGL: options.forceWebGL === true || !('gpu' in navigator),
    trackTimestamp: options.trackTimestamp === true,
  });
  await renderer.init();
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  const webgl2 = backend === 'WebGL2';
  renderer.setPixelRatio(level ? level.pixelRatio : Math.min(deviceRatio, 2));
  Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' });
  el.append(renderer.domElement);

  const theme = await themeOf(themeName, options, renderer);
  const compiled = compileScene(model, theme.compile);
  const assembled = assembleScene(compiled, theme);
  assembled.setSeason(seasonOf(options.season ?? 'auto'));
  const scene = new Scene();
  scene.add(assembled.root);
  const lit = theme instanceof LitTheme || theme instanceof PhotoTheme;

  const { frame } = modelFrame(model), E = frame.E;
  const box = homeBox(model), homeFrame = [box[0], box[1], box[2], box[3], box[4]] as const;
  const camera = new PerspectiveCamera(FOV, 1, 0.3, Math.max(500, frame.ext * 10));
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !reduceMotion;
  controls.dampingFactor = 0.08;
  controls.minDistance = 8 * E;
  controls.maxDistance = 130 * E;
  controls.maxPolarAngle = POLAR_CAP;

  const radius = frame.ext * 0.7, mid = new Vector3(frame.lotCx, 2, frame.lotCz);
  const rig = createRig(renderer, scene, { theme, mid, radius, lotBox: frame.lotBox, shadowMap: level ? level.shadowMap : 2048 });

  // real lights: Foto and Paris on WebGPU at the high tier only; elsewhere the glows are the night look
  const padLights = options.padLights !== undefined && options.padLights > 0 ? Math.floor(options.padLights) : undefined;
  const realLights = lit && options.quality !== 'low' && (!webgl2 || padLights !== undefined);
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

  const levels = new Levels(assembled, compiled.bands, options.level ?? null);
  const layerOn = new Map<GroupId, boolean>(GROUP_IDS.filter((g) => g !== 'static' && compiled.groups.includes(g)).map((g) => [g, true]));
  for (const id of options.off ?? []) if (layerOn.has(id)) layerOn.set(id, false);
  let sunAlt = options.sun ?? SKY_ALT[options.sky ?? 'day'], night = 0;

  function applySun(alt: number): void {
    sunAlt = alt;
    night = rig.apply(alt);
    lights.setNight(night);
  }
  applySun(sunAlt);
  layerOn.forEach((on, id) => { if (!on) { assembled.setGroup(id, false); lights.setGroup(id, false); } });

  // the overlay: markers and room chips over the canvas
  const rooms = model.rooms ?? [];
  const roomById = Object.fromEntries(rooms.map((r) => [r.id, r]));
  const storeys = compiled.bands;
  const roomTints = new RoomTints(rooms, theme);
  const glowDrivers = new GlowDrivers(compiled.drivers, compiled.doors, model, storeysOf(model), theme, (b) => levels.fade(b));
  let selection: string | null = null;
  const shownBand = (): number | undefined => (levels.level === null ? undefined : levels.level <= 0 ? GROUND_BAND : levels.level - 1);
  const overlayDeps: OverlayDeps = {
    camera, width: () => el.clientWidth, height: () => el.clientHeight, rooms, roomById, narrowBelow: 420, icon: () => '',
    options: { onMarker: options.onMarker, onRoom: options.onRoom }, reduceMotion,
    roofFade: () => levels.fade(compiled.bands - 1), mode: () => levels.mode, selection: () => selection, focus: () => null, markersOn: () => true,
    invalidate: () => invalidate(), shown: () => levels.level ?? storeys - 1, ghost: (id) => glowDrivers.ghost(id),
  } as OverlayDeps;
  // the overlay's host sits over the canvas and takes no pointer, so a drag that starts on a marker orbits
  const style = document.createElement('style');
  style.textContent = OVERLAY_STYLE;
  const host = document.createElement('div');
  host.className = 'h3d-overlay';
  el.append(style, host);
  const overlay: Overlay = createOverlay(host as unknown as OverlayElement, overlayDeps);

  // frame loop: on demand
  let raf = 0, dirty = true, ready = false, last: number | null = null, first = true, disposed = false, frameMs = 0;
  const times: number[] = [];
  function invalidate(): void {
    dirty = true;
    if (ready && !raf && !disposed) raf = requestAnimationFrame(tick);
  }
  function tick(now: number): void {
    raf = 0;
    if (disposed) return;
    const { dt, k } = frameStep(now, last, reduceMotion);
    last = now;
    let moving = false;
    if (syncCamera(controls, camera)) moving = true;
    if (levels.update(k)) moving = true;
    if (roomTints.update(k, night)) moving = true;
    if (glowDrivers.update(dt, k, night)) moving = true;
    if (overlay.frame(dt)) moving = true;
    if (governor && dt > 0) {
      const next = governor.update(dt * 1000);
      times.push(dt * 1000);
      if (times.length > 30) times.shift();
      frameMs = [...times].sort((a, b) => a - b)[times.length >> 1] ?? 0;
      if (next) applyLevel(next);
    }
    void renderer.render(scene, camera);
    if (first) {
      first = false;
      options.onFirstFrame?.();
    }
    if (moving || dirty) {
      dirty = false;
      raf = requestAnimationFrame(tick);
    } else {
      last = null;
      options.onIdle?.();
    }
  }
  function applyLevel(next: Level): void {
    level = next;
    renderer.setPixelRatio(next.pixelRatio);
    renderer.setSize(el.clientWidth, el.clientHeight, false);
    if (lit) rig.setShadowMap(next.shadowMap);
    lights.setEnabled(next.lights);
    options.onQuality?.(next);
    invalidate();
  }
  controls.addEventListener('change', () => {
    rig.fitFog(camera.position);
    invalidate();
  });

  // size: a ResizeObserver that ignores 1 px sizes (a layout pass in flight)
  let home = homeCamera(homeFrame, 1, FOV, 0.15, [controls.minDistance, controls.maxDistance]);
  let userMoved = false;
  function goHome(): void {
    home = homeCamera(homeFrame, camera.aspect, FOV, 0.15, [controls.minDistance, controls.maxDistance]);
    camera.position.copy(home.position);
    controls.target.copy(home.target);
    controls.update();
    rig.fitFog(camera.position);
    invalidate();
  }
  function resize(): void {
    const w = el.clientWidth, h = el.clientHeight;
    if (w <= 1 || h <= 1) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    overlay.resized(w < 420);
    if (!userMoved) goHome();
    else invalidate();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  controls.addEventListener('start', () => { if (!first) userMoved = true; });
  resize();

  // taps: a pointer that stays within 6 px of where it went down
  const ray = new Raycaster(), ndc = new Vector2();
  let down: [number, number] | null = null;
  const canvas = renderer.domElement;
  const local = (ev: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  };
  function pick(x: number, y: number): Tap {
    const r = canvas.getBoundingClientRect();
    ndc.set((x / (r.width || 1)) * 2 - 1, -(y / (r.height || 1)) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const room = levels.level === null ? null : pickRoom(assembled.root, ray, shownBand());
    return tapAction(overlay.at({ clientX: x + r.left, clientY: y + r.top }), room === null ? null : { room });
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
  const onUp = (ev: PointerEvent): void => {
    const d = down, up = local(ev);
    down = null;
    if (!d || !isTap(d, up)) return;
    const tap = pick(up[0], up[1]);
    options.onTap?.(tap);
    if ('marker' in tap) options.onMarker?.(tap.marker);
    else if ('room' in tap) {
      const id = typeof tap.room === 'number' ? rooms[tap.room]?.id : tap.room;
      if (id) options.onRoom?.(id);
    }
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointerup', onUp);

  // the first draw compiles the pipelines the future group and the fades would otherwise build on first use
  const futureOn = layerOn.get('future') ?? false;
  if (options.warmUp !== false) {
    if (compiled.groups.includes('future')) assembled.setGroup('future', true);
    lights.setGroup('future', true);
    // both seasons' batches, so a season switch builds no pipeline (the materials are shared, the shadow passes are not)
    if (compiled.batches.some((b) => b.season)) {
      const shown = assembled.season;
      assembled.setSeason(shown === 'summer' ? 'winter' : 'summer');
      await renderer.compileAsync(scene, camera);
      assembled.setSeason(shown);
    }
    await renderer.compileAsync(scene, camera);
    if (lit) await assembled.warmFades(() => renderer.compileAsync(scene, camera));
  }
  if (compiled.groups.includes('future')) assembled.setGroup('future', futureOn);
  lights.setGroup('future', futureOn);
  ready = true;
  invalidate();

  return {
    renderer, camera, controls, scene, assembled, compiled, model, lights, levels, governor, backend,
    layers: () => [...layerOn].map(([id, on]) => ({ id, on })),
    setLayer(id, on) {
      // a group the scene has not, or 'static', is not switchable
      if (!layerOn.has(id)) return;
      layerOn.set(id, on);
      assembled.setGroup(id, on);
      lights.setGroup(id, on);
      invalidate();
    },
    setLevel(k, instant) {
      const prev = levels.level;
      levels.setLevel(k, instant ?? reduceMotion);
      if (levels.level !== prev) roomTints.setHover(null);
      invalidate();
    },
    setMode(mode, instant) {
      const prev = levels.level;
      levels.setMode(mode, instant ?? reduceMotion);
      if (levels.level !== prev) roomTints.setHover(null);
      invalidate();
    },
    setSun(alt) { applySun(alt); invalidate(); },
    setSeason(choice) {
      assembled.setSeason(seasonOf(choice));
      invalidate();
    },
    season: () => assembled.season,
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
    pick,
    reset() { userMoved = false; goHome(); },
    invalidate,
    resize,
    quality: () => ({ level, frameMs }),
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerup', onUp);
      overlay.dispose();
      lights.dispose();
      rig.dispose();
      assembled.dispose();
      theme.dispose();
      void renderer.dispose();
      canvas.remove();
    },
  };
}
