// The runtime shell: a viewer you mount on an element. It draws a house model in Simple, Paris or Foto
// (the compiler's scene dressed by a theme), with orbit controls, a home view, the storey view, layer
// switches, the sun and the night, real night lights, markers and taps, and a quality governor that lowers
// the pixel ratio when frames run slow. Rendering is on demand: it draws while something moves or after
// `invalidate()`. The method names follow v1's `mount` result where they cost nothing (setLevel, setMode,
// setLayer, reset, resize, dispose); the API is fixed at M4.
import { BackSide, Color, DirectionalLight, HemisphereLight, Mesh, NeutralToneMapping, PerspectiveCamera, Raycaster, Scene, SphereGeometry, Vector2, Vector3, type Object3D } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mix, positionGeometry, select, uniform } from 'three/tsl';
import { MeshBasicNodeMaterial, PMREMGenerator, WebGPURenderer, type RenderTarget } from 'three/webgpu';
import { compileScene, GROUP_IDS, type CompiledScene, type GroupId } from '../compiler/index.js';
import { homeBox, loadModel, modelFrame, realLight, type HouseModel } from '../core/index.js';
import { LitTheme, PhotoTheme, RealTheme, SimpleTheme, assembleScene, type AssembledScene, type Theme } from '../materials/index.js';
import { frameStep, homeCamera, isTap, syncCamera } from './frame.js';
import { Governor, startLevel, type Level, type QualityHint } from './governor.js';
import { Levels } from './levels.js';
import { createLightRig, type LightRig } from './lights.js';
import { OVERLAY_STYLE, createOverlay, type Overlay, type OverlayChip, type OverlayDeps, type OverlayElement, type OverlayMarker } from './overlay.js';
import { pickRoom, tapAction, type Tap } from './picking.js';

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
  /** Layers that start switched off (Tulevik is `future`). */
  off?: readonly GroupId[];
  /** False skips the warm-up compile of the future group and the fades (to measure what it saves). Default true. */
  warmUp?: boolean;
  /** Turns the adaptive pixel ratio off: the device's ratio, capped at 2. */
  governor?: boolean;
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
  setMarkers(list: readonly OverlayMarker[]): void;
  setRoomChips(list: readonly OverlayChip[] | null): void;
  /** What a tap at CSS pixel (x, y) of the view would do. */
  pick(x: number, y: number): Tap;
  reset(): void;
  invalidate(): void;
  resize(): void;
  /** The level the governor holds now, and the median frame time it measures, ms. */
  quality(): { level: Level | null; frameMs: number };
  dispose(): void;
}

const FOV = 38, POLAR_CAP = 1.38, AZIMUTH = 235;
const rad = (d: number): number => (d * Math.PI) / 180;
const sunVector = (alt: number): Vector3 => new Vector3(Math.cos(rad(alt)) * Math.sin(rad(AZIMUTH)), Math.sin(rad(alt)), Math.cos(rad(alt)) * Math.cos(rad(AZIMUTH)));
const linear = (c: readonly number[]): Color => new Color().setRGB(c[0] as number, c[1] as number, c[2] as number);
const SKY_ALT = { day: 40, dusk: 6 } as const;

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

  const renderer = new WebGPURenderer({ antialias: true, forceWebGL: options.forceWebGL === true || !('gpu' in navigator) });
  await renderer.init();
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  const webgl2 = (renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend === true;
  renderer.setPixelRatio(level ? level.pixelRatio : Math.min(deviceRatio, 2));
  renderer.shadowMap.enabled = themeName !== 'simple';
  Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' });
  el.append(renderer.domElement);

  const theme = await themeOf(themeName, options, renderer);
  const compiled = compileScene(model, theme.compile);
  const assembled = assembleScene(compiled, theme);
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

  // the lit themes' rig: the sun is the one shadow caster; Foto brings its own sky and environment
  const sunLight = new DirectionalLight(0xfff2dd, 2.4), hemi = new HemisphereLight(0xcfe0f0, 0x8a8478, 1.1);
  sunLight.castShadow = true;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.05;
  const shadowSize = level ? level.shadowMap : 2048;
  sunLight.shadow.mapSize.set(shadowSize, shadowSize);
  const radius = frame.ext * 0.7, mid = new Vector3(frame.lotCx, 2, frame.lotCz);
  Object.assign(sunLight.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.1, far: radius * 5 });
  sunLight.shadow.camera.updateProjectionMatrix();
  let env: { dispose(): void } | null = null, backdrop: Object3D | null = null;
  // v1's rig: a shadowless fill from the home view's side by day, the sky as image-based light, neutral tone mapping
  const fill = new DirectionalLight(0xffffff, 0);
  if (lit) {
    scene.add(sunLight, sunLight.target, hemi, fill);
    renderer.toneMapping = NeutralToneMapping;
  } else scene.background = new Color(0x070d24);
  // Paris's sky: a gradient sphere (horizon to zenith, to the ground below) rendered once per light into the environment
  const sky = { zenith: uniform(new Color()), horizon: uniform(new Color()), ground: uniform(new Color()) };
  const skyScene = new Scene();
  {
    const m = new MeshBasicNodeMaterial({ side: BackSide }), y = positionGeometry.normalize().y;
    m.colorNode = select(y.greaterThan(0), mix(sky.horizon, sky.zenith, y.max(0).pow(0.6)), mix(sky.horizon, sky.ground, y.negate().mul(4).min(1)));
    skyScene.add(new Mesh(new SphereGeometry(1, 32, 16), m));
  }
  let pmrem: PMREMGenerator | null = null, envTarget: RenderTarget | null = null, envKey = '';

  // real lights: Foto and Paris on WebGPU at the high tier only; elsewhere the glows are the night look
  const realLights = lit && !webgl2 && options.quality !== 'low';
  const lights = createLightRig(compiled.anchors, { real: realLights });
  scene.add(lights.root);

  const levels = new Levels(assembled, compiled.bands, options.level ?? null);
  const layerOn = new Map<GroupId, boolean>(GROUP_IDS.filter((g) => g !== 'static' && compiled.groups.includes(g)).map((g) => [g, true]));
  for (const id of options.off ?? []) if (layerOn.has(id)) layerOn.set(id, false);
  let sunAlt = options.sun ?? SKY_ALT[options.sky ?? 'day'], night = 0;

  function applySun(alt: number): void {
    sunAlt = alt;
    const L = realLight(alt);
    night = L.night;
    lights.setNight(night);
    if (theme instanceof LitTheme) theme.night.value = night;
    if (!lit) return;
    const dir = L.key.dir ? new Vector3(...L.key.dir).normalize() : sunVector(alt);
    sunLight.color.copy(linear(L.key.color));
    sunLight.intensity = L.key.intensity;
    sunLight.visible = L.key.intensity > 0;
    fill.visible = L.fill.intensity > 0;
    fill.intensity = L.fill.intensity;
    fill.color.copy(linear(L.fill.color));
    fill.position.set(...L.fill.dir);
    sunLight.position.copy(mid).addScaledVector(dir, radius * 2);
    sunLight.target.position.copy(mid);
    hemi.color.copy(linear(L.hemi.sky));
    hemi.groundColor.copy(linear(L.hemi.ground));
    hemi.intensity = L.hemi.intensity;
    if (theme instanceof PhotoTheme) {
      env?.dispose();
      const sky = theme.environment(renderer, { sky: alt >= 8 ? 'day' : 'dusk', sun: dir.toArray() });
      env = sky;
      scene.background = sky.background;
      scene.backgroundRotation.y = sky.rotation;
      scene.backgroundIntensity = sky.backgroundIntensity;
      scene.environment = sky.environment;
      scene.environmentRotation.y = sky.rotation;
      scene.environmentIntensity = sky.environmentIntensity;
      if (!backdrop) scene.add((backdrop = theme.backdrop()));
    } else {
      scene.background = linear(L.horizon).lerp(linear(L.zenith), 0.5);
      const key = [...L.env.zenith, ...L.env.horizon, ...L.env.ground].map((v) => Math.round(v * 40)).join();
      if (key !== envKey) {
        envKey = key;
        sky.zenith.value.copy(linear(L.env.zenith));
        sky.horizon.value.copy(linear(L.env.horizon));
        sky.ground.value.copy(linear(L.env.ground));
        pmrem ??= new PMREMGenerator(renderer);
        envTarget?.dispose();
        envTarget = pmrem.fromScene(skyScene);
        scene.environment = envTarget.texture;
      }
      scene.environmentIntensity = L.env.intensity;
    }
  }
  applySun(sunAlt);
  layerOn.forEach((on, id) => { if (!on) { assembled.setGroup(id, false); lights.setGroup(id, false); } });

  // the overlay: markers and room chips over the canvas
  const rooms = model.rooms ?? [];
  const roomById = Object.fromEntries(rooms.map((r) => [r.id, r]));
  const storeys = compiled.bands;
  const overlayDeps: OverlayDeps = {
    camera, width: () => el.clientWidth, height: () => el.clientHeight, rooms, roomById, narrowBelow: 420, icon: () => '',
    options: { onMarker: options.onMarker, onRoom: options.onRoom }, reduceMotion,
    roofFade: () => levels.fade(compiled.bands - 1), mode: () => levels.mode, selection: () => null, focus: () => null, markersOn: () => true,
    invalidate: () => invalidate(), shown: () => levels.level ?? storeys - 1,
  } as OverlayDeps;
  // the overlay's host sits over the canvas and takes no pointer, so a drag that starts on a marker orbits
  const style = document.createElement('style');
  style.textContent = OVERLAY_STYLE;
  const host = document.createElement('div');
  host.className = 'h3d-overlay';
  el.append(style, host);
  const overlay: Overlay = createOverlay(host as unknown as OverlayElement, overlayDeps);

  // frame loop: on demand
  let raf = 0, dirty = true, last: number | null = null, first = true, disposed = false, frameMs = 0;
  const times: number[] = [];
  function invalidate(): void {
    dirty = true;
    if (!raf && !disposed) raf = requestAnimationFrame(tick);
  }
  function tick(now: number): void {
    raf = 0;
    if (disposed) return;
    const { dt, k } = frameStep(now, last, reduceMotion);
    last = now;
    let moving = false;
    if (syncCamera(controls, camera)) moving = true;
    if (levels.update(k)) moving = true;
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
    if (lit && sunLight.shadow.mapSize.x !== next.shadowMap) {
      sunLight.shadow.mapSize.set(next.shadowMap, next.shadowMap);
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }
    lights.setEnabled(next.lights);
    options.onQuality?.(next);
    invalidate();
  }
  controls.addEventListener('change', invalidate);

  // size: a ResizeObserver that ignores 1 px sizes (a layout pass in flight)
  let home = homeCamera(homeFrame, 1, FOV, 0.15, [controls.minDistance, controls.maxDistance]);
  let userMoved = false;
  function goHome(): void {
    home = homeCamera(homeFrame, camera.aspect, FOV, 0.15, [controls.minDistance, controls.maxDistance]);
    camera.position.copy(home.position);
    controls.target.copy(home.target);
    controls.update();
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
    const room = levels.level === null ? null : pickRoom(assembled.root, ray);
    return tapAction(overlay.at({ clientX: x + r.left, clientY: y + r.top }), room === null ? null : { room });
  }
  const onDown = (ev: PointerEvent): void => { down = local(ev); };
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
  canvas.addEventListener('pointerup', onUp);

  // the first draw compiles the pipelines the future group and the fades would otherwise build on first use
  const futureOn = layerOn.get('future') ?? false;
  if (options.warmUp !== false) {
    if (compiled.groups.includes('future')) assembled.setGroup('future', true);
    lights.setGroup('future', true);
    await renderer.compileAsync(scene, camera);
    if (lit) await assembled.warmFades(() => renderer.compileAsync(scene, camera));
  }
  if (compiled.groups.includes('future')) assembled.setGroup('future', futureOn);
  lights.setGroup('future', futureOn);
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
    setLevel(k, instant) { levels.setLevel(k, instant ?? reduceMotion); invalidate(); },
    setMode(mode, instant) { levels.setMode(mode, instant ?? reduceMotion); invalidate(); },
    setSun(alt) { applySun(alt); invalidate(); },
    setMarkers(list) { overlay.setMarkers(list); invalidate(); },
    setRoomChips(list) { overlay.setRoomChips(list); invalidate(); },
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
      canvas.removeEventListener('pointerup', onUp);
      overlay.dispose();
      lights.dispose();
      env?.dispose();
      envTarget?.dispose();
      pmrem?.dispose();
      assembled.dispose();
      theme.dispose();
      void renderer.dispose();
      canvas.remove();
    },
  };
}
