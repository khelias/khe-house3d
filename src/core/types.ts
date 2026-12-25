// The house model's types, hand-written to match schema/house3d.schema.json and what
// scripts/house3d_model.py accepts. Plain tuples, no three.js: the core runs anywhere.
// Optional keys are optional, not `| undefined` (exactOptionalPropertyTypes).

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];
/** [x0, z0, x1, z1] with x0 < x1 and z0 < z1. */
export type Rect2D = readonly [number, number, number, number];
/** y = a x + b z + c. */
export type PlaneEq = readonly [number, number, number];
export type Ring = readonly Vec2[];

export type RoofKind = 'shed' | 'hip' | 'gable' | 'flat';
export type Falls = 'east' | 'west' | 'north' | 'south';

export interface SnowGuard {
  a: Vec2;
  b: Vec2;
}

export interface RoofBase {
  thick: number;
  pitch_deg?: number;
  slope?: number;
  snow_guards?: SnowGuard[];
}

export interface ShedRoof extends RoofBase {
  kind?: 'shed';
  outline: Vec2[];
  falls: Falls;
  high_x?: number;
  high_z?: number;
  high_y: number;
}

export interface HipRoof extends RoofBase {
  kind: 'hip';
  rects: Rect2D[];
  eave_y: number;
}

export interface GableRoof extends RoofBase {
  kind: 'gable';
  rects: Rect2D[];
  eave_y: number;
  ridge: 'x' | 'z';
}

export interface FlatRoof extends RoofBase {
  kind: 'flat';
  rects: Rect2D[];
  y: number;
}

export type WingRoof = HipRoof | GableRoof | FlatRoof;
export type Roof = ShedRoof | WingRoof;

export interface Sidelight {
  end: 'a' | 'b';
  w: number;
}

export interface Opening {
  kind: 'window' | 'door' | 'glassdoor';
  c: number;
  w: number;
  h: number;
  sill?: number;
  glass?: number;
  glass_c?: number;
  panes?: { v?: number[]; h?: number[] };
  sidelights?: Sidelight[];
  hinge?: 'a' | 'b';
  swing?: Vec2;
  open?: number;
  finish?: 'cladding';
}

export interface Wall {
  a: Vec2;
  b: Vec2;
  t: number;
  top: number | string;
  level?: number;
  cut?: number;
  finish?: 'panel';
  openings?: Opening[];
}

export interface Furniture {
  kind?: string;
  rect?: Rect2D;
  circle?: Vec3;
  y: Vec2;
  level?: number;
  up?: 'x0' | 'x1' | 'z0' | 'z1';
  along?: 'x' | 'z';
  fronts?: [string, number][];
  basins?: 1 | 2;
  finish?: string;
  bloom?: boolean;
  art?: number;
  back?: string[];
  arm?: string[];
}

export interface Room {
  id: string;
  name: string;
  no?: string;
  level?: number;
  rects: Rect2D[];
  label?: Vec2;
  floor?: 'tile' | 'paving';
  type?: string;
  furnish?: boolean;
}

export interface Chimney {
  id: string;
  rect: Rect2D;
  top: number;
  level?: number;
}

/** A chimney with its level filled in and the storey cut it runs above (chimneysOf). */
export interface ChimneyPlaced {
  id: string;
  rect: Rect2D;
  top: number;
  level: number;
  cut: number;
}

export interface Fixture {
  id: string;
  kind: 'wall_updown' | 'wall_spot' | 'pendant';
  pos: Vec3;
  face?: Vec2;
  finish: 'black' | 'rattan' | 'white';
  level?: number;
  night?: boolean;
}

export interface Site {
  lot: Vec2[];
  hedges?: [Vec2, Vec2][];
  fences?: [Vec2, Vec2][];
  bar_fences?: [Vec2, Vec2][];
  decks?: (Rect2D | Vec2[])[];
  paving?: (Rect2D | Vec2[])[];
  porch?: Rect2D;
  sandpit?: { rect: Rect2D; height?: number };
  swing?: { rect: Rect2D; height?: number; slide?: Vec2 };
  pergola?: { rect: Rect2D; height?: number; modules?: number };
  trampoline?: { rect: Rect2D; height: number };
  planters?: { rect: Rect2D; y: Vec2; plant?: 'thuja' | 'low'; finish?: 'frame' | 'cladding' }[];
  steps?: { rect: Rect2D; height: number }[];
  lights?: { pos: Vec3; kind: 'ceiling' | 'wall'; face?: Vec2 }[];
  props?: { id: string; kind: string; at: Vec2; rot?: number }[];
  garage_roof?: { rect?: Rect2D; rects?: Rect2D[]; y: Vec2; rim?: number; bands?: number };
  posts?: { at: Vec2; top: number; size?: number; braces?: Vec2[] }[];
  outdoor_units?: { rect: Rect2D; y: Vec2; what?: string }[];
  gates?: {
    name?: string;
    a: Vec2;
    b: Vec2;
    height: number;
    kind: 'sliding' | 'swing1' | 'swing2';
    slide?: 'a' | 'b';
    opens?: 'in' | 'out';
  }[];
  trees?: { id: string; kind: string; pos: Vec2; height: number; crown: number }[];
  festive?: {
    icicles?: { path: Vec3[]; drop?: number; ground?: boolean }[];
    planters?: boolean;
    christmas_trees?: { pos: Vec2; height: number; base: number }[];
  };
}

export interface Look {
  surfaces?: Record<string, string | { color: string; roughness?: number; metalness?: number }>;
  cladding?: { pattern: 'plain' } | { pattern: 'boards'; angle_deg?: number; board?: number; groove?: number };
  roof?: { pattern: 'plain' | 'seam' | 'tile' };
  trims?: { openings?: boolean; corners?: boolean; fascia?: boolean; base?: boolean | { height: number } };
}

export interface Georef {
  crs?: string;
  origin_E?: number;
  origin_N?: number;
  x_axis_bearing_deg?: number;
  fit_rms_m?: number;
}

export interface Device {
  entity: string;
  name: string;
  room: string;
  pos: Vec3;
  look?: Vec2;
  fixture?: string;
  type?: string;
  role?: string;
}

export interface CarProfile {
  length: number;
  width: number;
  height: number;
  side: Vec2[];
  glass: Vec2[];
  wheels: { r: number; x: Vec2; track: number };
  lights: { front?: [Vec3, Vec3][]; rear?: [Vec3, Vec3][] };
}

export interface Car {
  entity?: string;
  name: string;
  room: string;
  profile: CarProfile;
  path: Vec2[];
}

export type FutureKind = 'pv' | 'charger' | 'battery' | 'greenhouse' | 'woodstore' | 'tub' | 'festoon';

export interface FutureItem {
  id: string;
  kind: FutureKind;
  name: string;
  pos: Vec2;
  rot?: number;
  size?: Vec2;
  as_of?: string;
  facts?: string[];
  roof?: string;
  kwp?: number;
  panels?: number;
  shape?: 'round' | 'octagon';
  deck?: { size: Vec2; offset: Vec2 };
  screens?: ('n' | 'e' | 's' | 'w')[];
  stove?: 'n' | 'e' | 's' | 'w';
  walks?: Rect2D[];
  walk_leds?: number[];
  /** A tub's heights above the ground: its rim, its deck's top, its screens' top and its chimney's top. */
  heights?: { rim?: number; deck?: number; screen?: number; chimney?: number };
  /** The bench on a stove tub's deck, drawn unless false. */
  bench?: boolean;
  /** A tub's screen boards: slanted with light between them (the default), or flat and close, the stove's side then covered whole from outside. */
  boards?: 'slanted' | 'flat';
  /** A woodstore's back edge, its highest. */
  height?: number;
  path?: Vec3[];
  posts?: Vec3[];
}

export interface Future {
  as_of: string;
  items: FutureItem[];
}

export interface Showcase {
  title?: string;
  intro?: string;
  rooms?: Record<string, { text?: string; photos?: string[] }>;
  features?: { id: string; name?: string; text?: string; icon?: string; pos: Vec3 }[];
  level_names?: Record<string, string>;
}

export interface Surroundings {
  source: string;
  buildings: { outline: Vec2[]; height: number; assumed?: boolean }[];
  roads: { outline: Vec2[]; holes?: Vec2[][] }[];
}

/** The merged model house3d_model.py's merge() gives (layers geometry, rooms, private, showcase, surroundings). */
export interface HouseModel {
  units?: string;
  axes?: string;
  ceiling: number;
  ceilings?: number[];
  levels?: number[];
  ground?: number;
  roofs: Record<string, Roof>;
  roof_steps?: { a: Vec2; b: Vec2; top: string; bot: string }[];
  walls?: Wall[];
  chimneys?: Chimney[];
  furniture?: Furniture[];
  fixtures?: Fixture[];
  site: Site;
  look?: Look;
  georef?: Georef;
  orientation?: { x_axis_bearing_deg?: number };
  rooms?: Room[];
  room_names?: Record<string, string>;
  devices?: Device[];
  car?: Car;
  future?: Future;
  showcase?: Showcase;
  surroundings?: Surroundings;
}

export const LAYER_NAMES = ['geometry', 'rooms', 'private', 'showcase', 'surroundings'] as const;
export type LayerName = (typeof LAYER_NAMES)[number];
export type Layers = Partial<Record<LayerName, Record<string, unknown>>>;

/** One storey: its index, floor and cut, absolute (storeysOf). */
export interface Storey {
  index: number;
  floor: number;
  cut: number;
}
export interface Storeys {
  ground: number;
  list: Storey[];
}

export interface Sun {
  alt: number;
  dir: Vec3;
}

export interface FaceSet {
  faces: { poly: Vec2[]; plane: PlaneEq; wing: number }[];
  edges: [Vec2, Vec2, PlaneEq][];
}
