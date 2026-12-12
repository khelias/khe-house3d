// The lit themes' material classes: what one cached material draws. A patterned surface is a
// class of its own (each is its own shader), so are the finishes that differ by roughness,
// metalness or transparency; everything matt shares `matt`, and a role is told apart from its
// class-mates by the role colour on its vertices (src/materials/assemble.ts). The record is total:
// a new role fails to compile until it has a class.
import type { Finish, MaterialRole } from '../compiler/index.js';

export const LIT_CLASSES = ['matt', 'cladding', 'roof', 'deck', 'staves', 'pavers', 'planks', 'tiles', 'splash', 'mesh', 'lawn', 'road', 'glass', 'sheer', 'water', 'pool', 'shade', 'kitchenTop', 'sofa', 'polish', 'steel', 'liner', 'sanitary', 'mirror', 'glow', 'card'] as const;
export type LitClass = (typeof LIT_CLASSES)[number];

export const LIT_CLASS_OF: Record<MaterialRole, LitClass> = {
  frame: 'matt', base: 'matt', trim: 'matt', chimney: 'matt', unit: 'matt', interior: 'matt', door: 'matt', outside: 'matt', hedge: 'matt', crown: 'matt', trunk: 'matt', bark: 'matt', fence: 'matt', neighbour: 'matt', neighbourRoof: 'matt', timber: 'matt', sand: 'matt', slide: 'matt', nest: 'matt', pad: 'matt', mat: 'matt', stone: 'matt', cut: 'matt', skirting: 'matt', linen: 'matt', fabric: 'matt', oak: 'matt', worktop: 'matt', cabinet: 'matt', furniture: 'matt', kitchen: 'matt', handle: 'matt', rug: 'matt', anthracite: 'matt', white: 'matt', stones: 'matt', darkOak: 'matt', mediumOak: 'matt', shell: 'matt', pot: 'matt', leaf: 'matt', bloom: 'matt', canvas: 'matt', artA: 'matt', artB: 'matt', artC: 'matt', artD: 'matt', brushGround: 'matt', brushA: 'matt', brushB: 'matt', brushC: 'matt', brushD: 'matt', snow: 'matt', farSnow: 'matt', cable: 'matt', rattan: 'matt', car: 'matt', spruce: 'matt', tyre: 'matt', crownUnder: 'matt', hedgeUnder: 'matt', studioBase: 'matt',
  cladding: 'cladding',
  roof: 'roof',
  deck: 'deck',
  tubWood: 'staves',
  paving: 'pavers',
  floor: 'planks',
  tile: 'tiles',
  splash: 'splash',
  mesh: 'mesh',
  lawn: 'lawn',
  road: 'road',
  glass: 'glass',
  sheer: 'sheer',
  water: 'water',
  tubWater: 'pool',
  shade: 'shade',
  kitchenTop: 'kitchenTop',
  sofa: 'sofa',
  blackGlass: 'polish', screen: 'polish',
  steel: 'steel',
  tubLiner: 'liner',
  sanitary: 'sanitary',
  mirror: 'mirror',
  glow: 'glow', tubGlow: 'glow', bulbHalo: 'glow', shadeGlow: 'glow', halo: 'glow', beam: 'glow', led: 'glow', wash: 'glow', carLamp: 'glow', carLampRear: 'glow', fanFill: 'glow',
  dust: 'sheer', net: 'sheer',
  baubleRed: 'matt', baubleGold: 'matt', baubleSilver: 'matt',
  leafCard: 'card', hedgeCard: 'card', bareCard: 'card', birchCard: 'card', hedgeWinter: 'card', tuft: 'card', needleCard: 'card', frondCard: 'card',
};

const MEMBERS = new Map<string, MaterialRole[]>();
for (const [role, c] of Object.entries(LIT_CLASS_OF) as [MaterialRole, LitClass][]) MEMBERS.set(c, [...(MEMBERS.get(c) ?? []), role]);

/** The surface a role is drawn as: the base strip and casings follow the frame unless the model names them (the splashback keeps its own sheen, v1 fixes its roughness). */
export function surfaceOf(role: MaterialRole, finish: Finish): MaterialRole {
  return (role === 'base' || role === 'trim') && !finish.surfaces[role] ? 'frame' : role;
}

/** Whether the model's look gives the role a roughness or a metalness of its own. */
const finished = (role: MaterialRole, finish: Finish): boolean => {
  const s = finish.surfaces[surfaceOf(role, finish)];
  return s !== undefined && (s.roughness !== undefined || s.metalness !== undefined);
};

/**
 * The class of a role: its table class, except that a role of a shared class whose look gives it its own
 * roughness or metalness is a class alone (`matt:oak`), since the finish belongs to the material.
 */
export function litClassOf(role: MaterialRole, finish: Finish): string {
  const c = LIT_CLASS_OF[role];
  return finished(role, finish) && (MEMBERS.get(c)?.length ?? 0) > 1 ? `${c}:${role}` : c;
}
