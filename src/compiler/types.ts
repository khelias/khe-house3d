// What the scene compiler produces and its builders emit. Renderer- and theme-agnostic: a Part
// carries a semantic role and declarative flags, never a colour, a material or a style. Imports
// three's core classes only.
import type { BufferGeometry } from 'three';

/** The layers the compiler draws (v1's layer ids, minus the animated and lit-only ones, which move in M3). */
export const LAYER_IDS = ['ground', 'site', 'props', 'trees', 'gates', 'surroundings', 'pergola', 'building', 'interior', 'future'] as const;
export type LayerId = (typeof LAYER_IDS)[number];

/**
 * Surface roles: what a theme colours alike. They are v1's surface names (kit.js REAL), so a lit
 * theme can take a model's `look.surfaces` by name; `splash` is the kitchen wall's tile role,
 * drawn in linen's colour, and `shade` the floor's soft gradient along the walls (a theme draws it translucent). Winter's, the car's and the lights' surfaces are not here.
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
  'snow', 'water', 'tubWood', 'tubLiner', 'splash', 'rattan', 'car', 'shade',
] as const;
export type MaterialRole = (typeof ROLES)[number];

/** The groups a viewer switches as a whole; `static` is everything that is always on. */
export const GROUP_IDS = ['static', 'surroundings', 'trees', 'future'] as const;
export type GroupId = (typeof GROUP_IDS)[number];

/** What a part's vertices stand for, kept through merging for later raycasts and per-room tints. */
export type RefKind = 'wall' | 'room';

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
  /** `'solid'`: a theme that draws edges outlines it (EdgesGeometry at 15 degrees). */
  edges: 'solid' | 'none';
  /** A theme may leave it out: v1 draws it in a lit style only. */
  decor: boolean;
  /** A vertex index kept per room (floors and glass); -1 for none. */
  room?: number;
  /** A wall's index in `model.walls`, or a room's, kept as a vertex range after merging. */
  ref?: { kind: RefKind; id: number };
  /** What it is, as v1's `userData.part` says (for tests; never read by a theme). */
  tag?: string;
}

/** Vertices `[start, start + count)` of a batch's geometry belong to one wall or room. */
export interface Range {
  kind: RefKind;
  id: number;
  start: number;
  count: number;
}

export interface Batch {
  key: string;
  group: GroupId;
  band: number;
  role: MaterialRole;
  cast: boolean;
  receive: boolean;
  decor: boolean;
  /** Non-indexed; position, normal and uv always, `color` and `room` when a part has them. */
  geometry: BufferGeometry;
  ranges: Range[];
  parts: number;
}

/** The outlines of every `edges: 'solid'` part of one (group, band, decor), as line segments. */
export interface EdgeBatch {
  key: string;
  group: GroupId;
  band: number;
  decor: boolean;
  geometry: BufferGeometry;
}

export interface CompileStats {
  fillBatches: number;
  edgeBatches: number;
  /** Fill batches that cast a shadow. */
  shadowBatches: number;
  triangles: number;
  /** Distinct (role, band) pairs: the materials a theme with one per pair needs. */
  roleBands: number;
  buildMs: number;
}

export interface CompiledScene {
  batches: Batch[];
  edges: EdgeBatch[];
  /** The lift bands (one per storey). */
  bands: number;
  /** The groups that hold at least one batch. */
  groups: GroupId[];
  stats: CompileStats;
}

export const batchKey = (p: Pick<Part, 'group' | 'band' | 'role' | 'cast' | 'receive' | 'decor'>): string =>
  `${p.group}|${p.band}|${p.role}|${p.cast ? 1 : 0}${p.receive ? 1 : 0}${p.decor ? 'd' : ''}`;
