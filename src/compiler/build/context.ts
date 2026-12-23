// What a layer builder gets and how it emits parts. Builders return Part[] with semantic roles
// and declarative flags; a theme decides what a role looks like.
import type { HouseModel, ItemLike, PlanFrame, RoofFrame, Storeys, Vec2, Wall } from '../../core/index.js';
import type { Finish } from '../finish.js';
import type { DoorRef, FoliageTier, LayerId, Mover, Part, Slot } from '../types.js';

export interface BuildContext {
  model: HouseModel;
  frame: PlanFrame;
  roof: RoofFrame;
  ceiling: number;
  storeys: Storeys;
  /** The outlines of the pit under the ground (core pitOf), which ground-level surfaces leave open. */
  pit: Vec2[][];
  finish: Finish;
  /** The theme's foliage tier: leaf and twig cards, bare crowns' branches and tufts are built only when it is set. */
  foliage?: FoliageTier;
  /** Replaceable things (glTF props in a theme that draws them), one per item; the compiler keeps the kinds a theme replaces. */
  slots: Slot[];
  /** Exterior door openings collected by the doorglow builder, for the runtime's door-alert driver and ghost hook. */
  doors: DoorRef[];
  /** The pieces the runtime moves (the car, the drive gate's leaves), collected by the builders that make them. */
  movers: Mover[];
  /** What the builders before this one emitted (the winter layer finds the walls behind its lights in it). */
  built: Part[];
  /** A wall's, room's or chimney's storey: its level, else the ground's. */
  levelOf: (o: { level?: number }) => number;
  /** A piece of furniture's or a fixture's storey. */
  storeyOf: (f: ItemLike) => number;
}

export type LayerBuilder = (ctx: BuildContext) => Part[];

/** The band where storey s's contents go: -1 (the ground group) for the lowest, else lift s - 1 (v1 `bands.of(s)`). */
export const bandOf = (ctx: Pick<BuildContext, 'storeys'>, s: number): number => (s <= 0 ? -1 : Math.min(s, ctx.storeys.list.length) - 1);

/** The band over storey s's cut (v1 `bands.above(s)`). */
export const bandAbove = (ctx: Pick<BuildContext, 'storeys'>, s: number): number => Math.max(0, Math.min(s, ctx.storeys.list.length - 1));

/** The height a wall is cut at, up to a roof or above its storey's cut, else 0. */
export const cutOf = (ctx: Pick<BuildContext, 'storeys' | 'ceiling' | 'levelOf'>, w: Wall): number => {
  const cut = ctx.storeys.list[ctx.levelOf(w)]?.cut ?? ctx.ceiling;
  return w.cut ?? (typeof w.top === 'string' || w.top > cut ? cut : 0);
};

export type PartInit = Pick<Part, 'role' | 'geometry'> & Partial<Omit<Part, 'role' | 'geometry' | 'layer'>>;

/** A collector for one layer: `add` fills a part's defaults (ground group, no shadows, no edges, not decor). */
export function sink(layer: LayerId): { parts: Part[]; add: (p: PartInit) => Part } {
  const parts: Part[] = [];
  return {
    parts,
    add(p) {
      const part: Part = { band: -1, group: 'static', cast: false, receive: false, edges: 'none', decor: false, ...p, layer };
      parts.push(part);
      return part;
    },
  };
}
