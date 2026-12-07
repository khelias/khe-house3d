// Foto's photographs (v1 house3d/scene/photo.js SURFACES and DETAILS) and the class split they make.
// A detail photograph multiplies a surface's colour in world space on the face's plane, its mean linear
// colour divided out so the model's colour stays the average (AGENTS.md rule 2); size is one repeat in
// metres [along the grain, across], strength how much of its variation shows, grain its angle in
// degrees from the face's level line ('look': the cladding's boards). A surface photograph replaces
// Päris's pattern on the surface's own UV, at repeat per UV unit.
import type { Finish, MaterialRole } from '../../compiler/index.js';
import { litClassOf } from '../classes.js';

export interface Detail {
  map: string;
  normal?: string;
  size: readonly [number, number];
  mean: readonly [number, number, number];
  strength: number;
  grain: number | 'look';
}

const WOOD = { map: 'wood.ktx2', size: [0.8, 0.8], mean: [0.202, 0.1273, 0.0769], grain: 0 } as const;
const CONCRETE = { map: 'concrete.ktx2', size: [1.1, 0.55], mean: [0.4818, 0.4818, 0.4818], grain: 0 } as const;
const OAK: Detail = { map: 'oak.ktx2', size: [0.8, 0.8], mean: [0.4342, 0.1721, 0.0506], strength: 0.6, grain: 0 };
const FABRIC = { map: 'fabric.ktx2', size: [0.3, 0.3], mean: [0.0768, 0.0768, 0.0768], grain: 0 } as const;

/** By name: v1's DETAILS with its roles sharing one entry where v1's are equal. */
export const DETAILS = {
  boards: { ...WOOD, normal: 'wood-normal.ktx2', strength: 0.5, grain: 'look' },
  render: { ...CONCRETE, strength: 0.35 },
  metal: { map: 'metal.ktx2', normal: 'metal-normal.ktx2', size: [1, 1], mean: [0.6716, 0.7233, 0.7831], grain: 90, strength: 0.6 },
  clay: { map: 'clay.ktx2', normal: 'clay-normal.ktx2', size: [0.2, 0.2], mean: [0.3428, 0.188, 0.1079], strength: 0.7, grain: 90 },
  masonry: { ...CONCRETE, strength: 0.8 },
  deck: { ...WOOD, normal: 'wood-normal.ktx2', strength: 0.55 },
  staves: { ...WOOD, normal: 'wood-normal.ktx2', strength: 0.7, grain: 90 },
  timber: { ...WOOD, strength: 0.9 },
  oak: OAK,
  tile: { ...CONCRETE, strength: 0.2 },
  splash: { ...CONCRETE, strength: 0.15 },
  stone: { ...CONCRETE, strength: 0.5 },
  fabric: { ...FABRIC, strength: 0.5 },
  linen: { ...FABRIC, strength: 0.3 },
} satisfies Record<string, Detail>;
export type DetailName = keyof typeof DETAILS;

const DETAIL_OF: Partial<Record<MaterialRole, DetailName>> = {
  base: 'masonry', chimney: 'masonry', deck: 'deck', tubWood: 'staves', timber: 'timber',
  floor: 'oak', oak: 'oak', mediumOak: 'oak', darkOak: 'oak', skirting: 'oak',
  tile: 'tile', splash: 'splash', worktop: 'stone', kitchenTop: 'stone', fabric: 'fabric', sofa: 'fabric', linen: 'linen',
};

/** The detail a role takes: by the table, the cladding's and roof's by the model's pattern. */
export function detailOf(role: MaterialRole, finish: Finish): DetailName | null {
  if (role === 'cladding') return finish.cladding.pattern === 'boards' ? 'boards' : 'render';
  if (role === 'roof') return finish.roof.pattern === 'tile' ? 'clay' : 'metal';
  return DETAIL_OF[role] ?? null;
}

export interface Surface {
  map: string;
  normal?: string;
  rough?: string;
  repeat: number;
  roughness?: number;
  /** The mean divided out, the model's colour kept; without one the photograph's own colour (or tint) shows. */
  mean?: readonly [number, number, number];
  tint?: string;
  /** The lawn grade's mottle scale, in repeats. */
  mottle?: number;
}

export const SURFACES = {
  grass: { map: 'lawn.ktx2', normal: 'lawn-normal.ktx2', repeat: 0.5, roughness: 1, mottle: 3 },
  meadow: { map: 'lawn.ktx2', repeat: 0.125, roughness: 1, mottle: 12, tint: '#c9c29a' },
  asphalt: { map: 'road.ktx2', normal: 'road-normal.ktx2', rough: 'road-rough.ktx2', repeat: 0.33 },
  paving: { map: 'paving.ktx2', normal: 'paving-normal.ktx2', repeat: 0.5, mean: [0.2527, 0.2535, 0.2303] },
} satisfies Record<string, Surface>;
export type SurfaceName = keyof typeof SURFACES;

const SURFACE_OF: Partial<Record<MaterialRole, SurfaceName>> = { lawn: 'grass', outside: 'meadow', road: 'asphalt', paving: 'paving' };

/** Every file a quality tier loads besides the skies: normal maps on the high tier only. */
export function photoFiles(high: boolean): string[] {
  const all = [...Object.values(DETAILS), ...Object.values(SURFACES)].flatMap((d: Detail | Surface) => [d.map, high && d.normal, 'rough' in d && d.rough]);
  return [...new Set(all.filter((f): f is string => typeof f === 'string'))];
}

/** A Foto class: the lit class, then `+` and the photograph's name, so roles under different photographs never share a material. */
export function photoClassOf(role: MaterialRole, finish: Finish): string {
  const lit = litClassOf(role, finish), photo = SURFACE_OF[role] ?? detailOf(role, finish);
  return photo ? `${lit}+${photo}` : lit;
}

/** The lit class and the photograph of a Foto class. */
export function splitClass(cls: string): { lit: string; photo: string | null } {
  const at = cls.indexOf('+');
  return at < 0 ? { lit: cls, photo: null } : { lit: cls.slice(0, at), photo: cls.slice(at + 1) };
}

export const isSurface = (name: string): name is SurfaceName => name in SURFACES;
export const isDetail = (name: string): name is DetailName => name in DETAILS;
