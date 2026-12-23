// What the scene compiler produces and its builders emit. Renderer- and theme-agnostic: a Part
// carries a semantic role and declarative flags, never a colour, a material or a style. Imports
// three's core classes only.
import type { BufferGeometry } from 'three';
import type { Finish } from './finish.js';

/** The layers the compiler draws (v1's layer ids). */
export const LAYER_IDS = ['ground', 'site', 'props', 'trees', 'gates', 'surroundings', 'pergola', 'building', 'interior', 'fixtures', 'lights', 'future', 'winter', 'car', 'fans', 'doorglow', 'studio'] as const;
export type LayerId = (typeof LAYER_IDS)[number];

/**
 * Surface roles: what a theme colours alike. They are v1's surface names (kit.js REAL), so a lit
 * theme can take a model's `look.surfaces` by name; `splash` is the kitchen wall's tile role,
 * drawn in linen's colour, and `shade` the floor's soft gradient along the walls (a theme draws it translucent). `crownUnder` and `hedgeUnder` are the dark bodies under a foliage tier's cards, `leafCard`, `hedgeCard`, `bareCard`, `birchCard` the cards on crowns, hedges and bare crowns, `tuft` a grass tuft, `needleCard` and `frondCard` the cut cards of a thuja's needles and a fern's fronds (a theme draws the last two on its prop parts). `glow` is an emissive night light (a bulb, an LED line: its uv at (0.5, 0.5) is full, a plane's own 0 to 1 fades to its edge, its `color` attribute dims it); decor, drawn by lit themes and brought up by the night. `halo` is such a light that falls off softly from its middle (a lamp's halo, its pool on the ground, an indoor lamp's wash), `beam` an outdoor wall lamp's wash up or down the facade: narrow at the lamp, widening and fading, its uv's y 0 at the lamp and 1 where a full wash ends. `dust` is the snow's translucent dusting over paving and decks; `spruce`, `baubleRed`, `baubleGold` and `baubleSilver` dress the Christmas tree; `led` is a festive LED with its halo (one quad pair, the glow shader draws both), `wash` the light it throws on a wall and `cable` the string's dark wire; `farSnow` the snow over the land round the lot (a darker white than `snow`), `hedgeWinter` a hedge's winter cards (the hedge's leaf tint dulled), `tyre`, `carLamp` and `carLampRear` are the car's, `fanFill` a camera fan (fill and outline). `tubWater` is the octagon hot tub's water, dark and see-through over its liner (`water` the round tub's), `tubGlow` the blue night light on that water and on the walls above it (its uv spans the water from 0 to 1, or sits at the middle). `bulbHalo` is the soft glow round a light-string bulb (a crossed quad pair, v1's sprite: 1 in the middle, 0.45 at 0.3 of its radius, 0 at the edge). `shadeGlow` is the warm light that fills a pendant lamp's shade, an even glow over a second dome just outside it (its `color` attribute dims it).
 */
export const ROLES = [
  'cladding', 'roof', 'frame', 'base', 'trim', 'chimney', 'unit', 'glass', 'interior', 'door', 'floor', 'tile', 'deck', 'paving',
  'lawn', 'outside', 'hedge', 'crown', 'trunk', 'bark', 'fence', 'neighbour', 'neighbourRoof', 'road',
  'timber', 'sand', 'slide', 'nest', 'pad', 'mat', 'net', 'mesh', 'stone',
  'cut', 'skirting', 'linen', 'fabric', 'oak', 'worktop', 'cabinet', 'furniture',
  'kitchen', 'kitchenTop', 'handle', 'steel', 'blackGlass', 'screen', 'rug', 'sheer', 'sofa',
  'anthracite', 'white', 'sanitary', 'mirror', 'stones', 'darkOak', 'mediumOak', 'shell',
  'pot', 'leaf', 'bloom', 'canvas', 'artA', 'artB', 'artC', 'artD',
  'brushGround', 'brushA', 'brushB', 'brushC', 'brushD',
  'snow', 'farSnow', 'water', 'tubWood', 'tubLiner', 'splash', 'rattan', 'car', 'shade',
  'glow', 'dust', 'spruce', 'baubleRed', 'baubleGold', 'baubleSilver', 'tyre', 'led', 'wash', 'cable', 'carLamp', 'carLampRear', 'fanFill',
  'studioBase', 'crownUnder', 'hedgeUnder', 'leafCard', 'hedgeCard', 'bareCard', 'birchCard', 'hedgeWinter', 'tuft', 'needleCard', 'frondCard',
  'halo', 'beam', 'tubWater', 'tubGlow', 'bulbHalo', 'shadeGlow',
] as const;
export type MaterialRole = (typeof ROLES)[number];

/** A lamp's light: a plain glow, a soft halo or pool, or a wall wash. */
const LIGHT_ROLES: ReadonlySet<MaterialRole> = new Set(['glow', 'halo', 'beam', 'tubGlow', 'bulbHalo', 'shadeGlow']);
export const isLight = (role: MaterialRole): boolean => LIGHT_ROLES.has(role);

/** The groups a viewer switches as a whole; `static` is everything that is always on. `icicles` is the roof-height festive lights, which the runtime hides while the roof is not fully shown (they are not a layer a user switches). `cuts` is the section caps of the walls cut at a storey's cut, one batch per band: the runtime shows them while the band over the cut is lifted. */
export const GROUP_IDS = ['static', 'surroundings', 'trees', 'future', 'car', 'fans', 'icicles', 'cuts'] as const;
export type GroupId = (typeof GROUP_IDS)[number];

/** The season a part is drawn in; a part without one is drawn all year. */
export type Season = 'summer' | 'winter';

/** What a part's vertices stand for, kept through merging for later raycasts and per-room tints. */
export type RefKind = 'wall' | 'room' | 'feature';

/** One drawn piece, geometry in world space (transforms baked), straight from a builder. */
export interface Part {
  layer: LayerId;
  role: MaterialRole;
  geometry: BufferGeometry;
  /** The lift band it belongs to: -1 for the ground group (never lifts), else v1's lift index (storey s above the ground is band s - 1). */
  band: number;
  group: GroupId;
  cast: boolean;
  receive: boolean;
  /** Drawn in this season only (a crown's cards in summer, a bare crown's twig cards in winter); absent: all year. */
  season?: Season;
  /** Moves as one piece: the id of a mover (`Scene.movers`), which the runtime sets a matrix on; its geometry is in world space at rest (matrix identity). */
  mover?: string;
  /** `'solid'`: a theme that draws edges outlines it (EdgesGeometry at 15 degrees). */
  edges: 'solid' | 'none';
  /** A theme may leave it out: v1 draws it in a lit style only. */
  decor: boolean;
  /** The complement of `decor`: drawn only by a theme that leaves decor out (a wireframe neighbour's full-height block). */
  plain?: boolean;
  /** A replaceable thing's kind (v1's `look.model` name): a theme that lists it in `replace` gets a slot instead of this shape. */
  replaces?: string;
  /** A vertex index kept per room (floors and glass); -1 for none. */
  room?: number;
  /** A wall's index in `model.walls`, or a room's, kept as a vertex range after merging. */
  ref?: { kind: RefKind; id: number };
  /** Glow driver ref (`'night'`, `'fixture:<id>'`, `'door:<wall>.<opening>'`, `'band:<k>'` for the night while band k is shown); defaults to `'night'` on light parts (`isLight`). */
  drive?: string;
  /** What it is, as v1's `userData.part` says (for tests; never read by a theme). */
  tag?: string;
}

/** An exterior door opening that can glow red on alert, with its ghost point for the marker overlay. */
export interface DoorRef {
  /** Driver ref: `door:<wall index>.<opening index>`. */
  ref: string;
  x: number;
  z: number;
  /** Centre of the opening at 60% of its height, where an alert door marker moves as a ghost. */
  at: readonly [number, number, number];
  storey: number;
  band: number;
  /** The opening's width and height, its bottom's height, the wall's turn about y and its thickness (what an alert drawn over the opening needs). */
  w: number;
  h: number;
  y0: number;
  turn: number;
  t: number;
}

/** Vertices `[start, start + count)` of a batch's geometry belong to one wall or room. */
export interface Range {
  kind: RefKind;
  id: number;
  start: number;
  count: number;
}

/** A material class: what one cached material draws. The theme names it (`classOf`); to the compiler it is an opaque string. */
export type MaterialClass = string;

export interface Batch {
  key: string;
  group: GroupId;
  band: number;
  /** The theme's class of every role in the batch. */
  class: MaterialClass;
  /** The roles of the batch's vertices, as the `role` attribute's indices into ROLES, in first-seen order. */
  roles: MaterialRole[];
  cast: boolean;
  receive: boolean;
  /** The season every part of the batch is drawn in; absent: all year. */
  season?: Season;
  /** The mover every part of the batch belongs to; absent: it stands still. */
  mover?: string;
  /** Non-indexed; position, normal, uv, room (-1 for none) and `role` (the role's index in ROLES) always, `color` when a part has it. */
  geometry: BufferGeometry;
  ranges: Range[];
  parts: number;
}

/** The outlines of every `edges: 'solid'` part of one (group, band), as line segments. */
export interface EdgeBatch {
  key: string;
  group: GroupId;
  band: number;
  /** As the fill batch's: the season it is drawn in and the mover it moves with. */
  season?: Season;
  mover?: string;
  geometry: BufferGeometry;
}

/** A replaceable thing a theme draws itself (a glTF prop): where, which way and the box it is fitted into. */
export interface Slot {
  /** v1's `look.model` name: `bin`, `garden-table`, `pot`, `mailbox`, `lamp-post`, `thuja`, `fern`, `plant`, `plant-bloom`. */
  kind: string;
  group: GroupId;
  band: number;
  cast: boolean;
  receive: boolean;
  /** World position of its foot. */
  at: readonly [number, number, number];
  /** Radians about the vertical axis, as the shapes are turned. */
  turn: number;
  /** [w, h, d] metres the model is fitted into, or null to keep its own size. */
  fit: readonly [number, number, number] | null;
}

/** How much foliage a theme asks for. */
export type FoliageTier = 'low' | 'high';

/** What a theme asks of the compiler: how it classes roles, and what it draws. */
export interface CompileOptions {
  /** The class of a role under the model's finish. */
  classOf: (role: MaterialRole, finish: Finish) => MaterialClass;
  /** Draw parts flagged `decor` (and leave out those flagged `plain`). */
  decor: boolean;
  /** Build edge batches. */
  edges: boolean;
  /** Kinds the theme draws itself: their shapes are dropped and their slots emitted. */
  replace?: readonly string[];
  /** The foliage tier the theme draws: leaf and twig cards, bare crowns' branches and edge tufts (`low` at half the cards); absent: none. */
  foliage?: FoliageTier;
  /** False leaves the lawn's grass tufts out (the foliage tier's other cards stay). */
  tufts?: boolean;
  /** `'studio'` builds the house alone (pergola, building, interior) on a base, and records its box in the scene; the default is the garden. */
  stage?: 'garden' | 'studio';
}

/** Counts of the scene as one season draws it: summer's (the default), the batches only winter draws left out; `sceneStats(batches, edges, ms, 'winter')` counts winter's. */
export interface CompileStats {
  fillBatches: number;
  edgeBatches: number;
  /** Fill batches that cast a shadow. */
  shadowBatches: number;
  triangles: number;
  /** Distinct (class, band) pairs: the materials a theme with one per pair needs. */
  classBands: number;
  buildMs: number;
}

/**
 * Where a night light stands: the runtime builds its real lights from these (at most 8, Foto and Paris on WebGPU) and
 * reads no geometry code. Positions are world metres; the glow geometry the same items carry in v1 is not yet compiled.
 */
export interface LightAnchor {
  /** The item's id (a future item's, or `pergola`). */
  id: string;
  kind: 'tub' | 'festoon' | 'pergola';
  light: 'point' | 'spot';
  group: GroupId;
  position: readonly [number, number, number];
  /** A spot's aim. */
  target?: readonly [number, number, number];
  color: string;
  /** v1's power: the light's intensity at full night. */
  intensity: number;
  /** v1's reach, metres. */
  distance: number;
  angle?: number;
  penumbra?: number;
}

/** A piece the runtime moves: a matrix set on every batch with its id (the geometry is in world space at rest). */
export interface Mover {
  id: string;
  /** `car`: the matrix takes the car from its parked pose; `slide` and `swing`: a gate leaf. */
  kind: 'car' | 'slide' | 'swing';
  /** The point it turns about at rest: the parked car's foot (x, 0, z), a swing leaf's hinge. */
  pivot: readonly [number, number, number];
  /** The car's heading at rest, radians about y (v1's `atan2(-tz, tx)`). */
  yaw?: number;
  /** A sliding leaf's travel when fully open, metres [x, z]. */
  travel?: readonly [number, number];
  /** A swing leaf's turn about its hinge when fully open, radians. */
  turn?: number;
  /** The gate the leaf belongs to (its index in `site.gates`). */
  gate?: number;
}

export interface CompiledScene {
  batches: Batch[];
  edges: EdgeBatch[];
  /** The lift bands (one per storey). */
  bands: number;
  /** Number of rooms in the model (the `room` vertex attribute runs -1 to rooms - 1). */
  rooms: number;
  /** The model's finish, for a theme's patterned materials. */
  finish: Finish;
  /** Replaced things, one per item, for the kinds the options list. */
  slots: Slot[];
  /** Where the night lights stand, in the order the runtime keeps them when it has to drop some. */
  anchors: LightAnchor[];
  /** Glow driver refs indexed by the per-vertex `drive` attribute on glow batches; slot 0 is always `'night'`. */
  drivers: string[];
  /** Exterior door openings with their driver refs and ghost points for door-alert markers. */
  doors: DoorRef[];
  /** The pieces the runtime moves, by id. */
  movers: Mover[];
  /** The groups that hold at least one batch. */
  groups: GroupId[];
  stats: CompileStats;
  /** The studio stage: the plan box [x0, z0, x1, z1, top] of what stands on the base, before the base's margin. */
  studio?: readonly [number, number, number, number, number];
}

/** Whether a batch is drawn in the season: one without a season is drawn in both. */
export const inSeason = (b: Pick<Batch, 'season'>, season: Season): boolean => b.season === undefined || b.season === season;

export const batchKey = (p: Pick<Part, 'group' | 'band' | 'cast' | 'receive' | 'season' | 'mover'>, cls: MaterialClass): string =>
  `${p.group}|${p.band}|${cls}|${p.cast ? 1 : 0}${p.receive ? 1 : 0}${p.season ? `|${p.season}` : ''}${p.mover ? `|@${p.mover}` : ''}`;

/** The key of the outlines of one (group, band, season, mover): none of the last two for a part that has neither. */
export const edgeKey = (p: Pick<Part, 'group' | 'band' | 'season' | 'mover'>): string => `${p.group}|${p.band}${p.season ? `|${p.season}` : ''}${p.mover ? `|@${p.mover}` : ''}`;

/** The lift band of the ground group, which never lifts. */
export const GROUND_BAND = -1;

/** The lift bands a scene of `bands` storeys has, the ground's included. */
export const bandIds = (bands: number): number[] => Array.from({ length: bands + 1 }, (_, i) => i - 1);
