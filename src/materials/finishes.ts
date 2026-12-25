// The lit themes' default surfaces and finishes (v1 house3d/scene/kit.js REAL and FINISH) as total
// records over the roles and classes, and what a model's look changes of them: a light, matt
// architectural model. A role's colour is the model's `look.surfaces` entry when it names one, else
// this palette; the base strip and the casings, which the compiler always draws as `base` and
// `trim`, take the frame's colour unless the model names them, and the splashback takes linen's.
import { Color } from 'three';
import type { Finish, MaterialRole } from '../compiler/index.js';
import { LIT_CLASS_OF, surfaceOf } from './classes.js';

export const REAL_COLORS: Record<MaterialRole, string> = {
  cladding: '#e6e4df', roof: '#6e7377', frame: '#f0f0ed', base: '#8e8c87', trim: '#ebebe7',
  chimney: '#a9a7a1', unit: '#e4e4e0', glass: '#9fb8c4', interior: '#e4e3df', door: '#f2f1ed',
  floor: '#cdbfa8', tile: '#9a9690', deck: '#8a8178', paving: '#c4c0b8', lawn: '#7b9860',
  outside: '#b7b6ad', hedge: '#44633d', crown: '#5d7c4b', trunk: '#5b4636', bark: '#e3ddd2',
  fence: '#5a5d60', neighbour: '#cfcac0', neighbourRoof: '#6f6b66', road: '#6b6b68', timber: '#8a6a4c',
  sand: '#d6c6a0', slide: '#9ed8c2', nest: '#3d4a5c', pad: '#3f8a4b', mat: '#202325',
  net: '#151719', mesh: '#2c2f31', stone: '#56595b', cut: '#2a2d30', skirting: '#c9a67c',
  linen: '#ecebe6', fabric: '#7d8792', oak: '#d6c2a2', worktop: '#3b3b3b', cabinet: '#e6e5e0',
  furniture: '#a59f95', kitchen: '#dcdad5', kitchenTop: '#575553', handle: '#2b2c2e', steel: '#a4a7aa',
  blackGlass: '#0e0f11', screen: '#07080a', rug: '#b9b1a3', sheer: '#f4f2ec', sofa: '#4a4c51',
  anthracite: '#3b3d40', white: '#eeeeeb', sanitary: '#f7f7f4', mirror: '#d3dade', stones: '#46484a',
  darkOak: '#7f6145', mediumOak: '#b08a62', shell: '#1c1d1f', pot: '#d4cec4', leaf: '#4b7343',
  bloom: '#d98aa0', canvas: '#efe9de', artA: '#c4744e', artB: '#8da488', artC: '#d8b05c',
  artD: '#3e5a6f', brushGround: '#c9ced3', brushA: '#5d7086', brushB: '#8e9caa', brushC: '#e2e5e8',
  brushD: '#3d4b5b', snow: '#f1f4f7', water: '#4a8a8c', tubWood: '#2f251f', tubLiner: '#23272c',
  splash: '#ecebe6', rattan: '#b89568', car: '#2f3336', shade: '#000000', glow: '#ffc27a', tubGlow: '#43a6ed',
  // v1's under-bodies and card tints (photo.js CROWN_UNDER, HEDGE_UNDER, LEAF, the bare twigs'); a tuft and a frond carry their own colours
  crownUnder: '#1f2a19', hedgeUnder: '#26331f', leafCard: '#738e5c', hedgeCard: '#738e5c', bareCard: '#8a7f76', birchCard: '#7a6566',
  // v1's kit.js REAL for the tree, the snow's dust and the land's far snow, the lights' warm tints (winter.js LED, WASH), the car's lamps and the fans' line colour (C.line)
  dust: '#f1f4f7', spruce: '#2b4a2f', baubleRed: '#a8232c', baubleGold: '#d0a038', baubleSilver: '#c4c8cd', tyre: '#2f3336', led: '#ffd59a', wash: '#ffb466', cable: '#1d1f21', carLamp: '#ffffff', carLampRear: '#ff7c76', farSnow: '#8f9db0', hedgeWinter: '#56644a', fanFill: '#6fe3ff',
  // the studio stage's base (v1 house3d.js STUDIO.base)
  studioBase: '#f4f3ef',
  tuft: '#ffffff', needleCard: '#44633d', frondCard: '#ffffff',
  // the warm tints of v1's light textures (lights.js)
  halo: '#ffd49a', beam: '#ffd8a2', bulbHalo: '#ffe2aa', shadeGlow: '#ffcf8a',
  // v1's octagon tub water (future.js), see-through to the liner
  tubWater: '#1d4b58',
};

export interface Sheen {
  roughness: number;
  metalness: number;
}

const MATT: Sheen = { roughness: 0.85, metalness: 0 };

/** What differs from a matt surface, by class: whatever is polished takes the sky's sheen, the sofa's fabric none. */
const SHEEN: Partial<Record<string, Partial<Sheen>>> = {
  glass: { roughness: 0.15 }, kitchenTop: { roughness: 0.32 }, sofa: { roughness: 1 }, polish: { roughness: 0.12 },
  steel: { roughness: 0.38, metalness: 0.65 }, water: { roughness: 0.06 }, pool: { roughness: 0.07, metalness: 0.12 }, liner: { roughness: 0.16, metalness: 0.08 },
  sanitary: { roughness: 0.18 }, mirror: { roughness: 0.08, metalness: 0.2 }, splash: { roughness: 0.42 },
};

/** The open door's alert red: its panes (the glow role tinted to it), outline and halo. */
export const DOOR_RED = '#ff3b2f';

/** Opacity of the classes that stay transparent (v1 GLASS_OPACITY, SHEER_OPACITY, SHADE_OPACITY, the octagon tub's water). */
export const OPACITY: Record<string, number> = { glass: 0.35, sheer: 0.55, shade: 0.18, pool: 0.72 };

/** The role whose look entry a class takes its finish from: `matt:oak` is oak's, a lone class its only member. */
function roleOfClass(cls: string): MaterialRole | undefined {
  const at = cls.indexOf(':');
  if (at >= 0) return cls.slice(at + 1) as MaterialRole;
  const own = (Object.entries(LIT_CLASS_OF) as [MaterialRole, string][]).filter(([, c]) => c === cls);
  return own.length === 1 ? own[0]![0] : undefined;
}

/** A class's roughness and metalness: the table over matt, then the model's own for the role that owns the class. */
export function sheenOf(cls: string, finish: Finish): Sheen {
  const base = cls.split(':')[0]!;
  const own = roleOfClass(cls), given = own ? finish.surfaces[surfaceOf(own, finish)] : undefined;
  return {
    ...MATT, ...SHEEN[base],
    ...(given?.roughness !== undefined && { roughness: given.roughness }),
    ...(given?.metalness !== undefined && { metalness: given.metalness }),
  };
}

/** The sRGB hex a role is drawn in: the model's surface, else the palette, with the base, trim and splash fallbacks. */
export function roleHex(role: MaterialRole, finish: Finish): string {
  const named = finish.surfaces[role]?.color;
  if (named) return named;
  if (role === 'base' || role === 'trim') return finish.surfaces.frame?.color ?? REAL_COLORS.frame;
  if (role === 'splash') return finish.surfaces.linen?.color ?? REAL_COLORS.linen;
  return REAL_COLORS[role];
}

/** The same as a linear colour for a vertex attribute (a new Color each call). */
export const roleColor = (role: MaterialRole, finish: Finish): Color => new Color(roleHex(role, finish));
