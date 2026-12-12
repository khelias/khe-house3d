// The scene compiler: a house model in, a few dozen merged batches out. Renderer- and
// theme-agnostic; a theme (src/materials) dresses the roles.
import type { HouseModel } from '../core/index.js';
import { levelOf, modelFrame, pitOf, storeyOfItem, storeysOf } from '../core/index.js';
import { lightAnchors } from './anchors.js';
import { batchParts } from './batch.js';
import type { BuildContext } from './build/context.js';
import { finishOf } from './finish.js';
import { BUILDERS, STUDIO_LAYERS } from './layers.js';
import { studioBox } from './build/studio.js';
import type { CompileOptions, CompiledScene, DoorRef, FoliageTier, LayerId, Mover, Part, Slot } from './types.js';

export * from './types.js';
export { batchParts, drawn, EDGE_THRESHOLD_DEG } from './batch.js';
export { lightAnchors } from './anchors.js';
export { STUDIO_BASE } from './build/studio.js';
export { sceneStats } from './stats.js';
export { finishOf, type Finish } from './finish.js';
export { mulberry } from './build/winter-lights.js';
export { carCurve, carPose } from './build/car.js';
export { driveGateOf } from './build/gates.js';
export { DOOR_GLOW_AT, DOOR_INSET, DOOR_PANE_OUT } from './build/doorglow.js';
export type { BuildContext, LayerBuilder } from './build/context.js';

export function contextOf(model: HouseModel, foliage?: FoliageTier): BuildContext {
  const { roof, frame } = modelFrame(model);
  const storeys = storeysOf(model);
  return {
    model, frame, roof, ceiling: model.ceiling, storeys, pit: pitOf(model, storeys), finish: finishOf(model), slots: [], doors: [], movers: [], built: [], ...(foliage && { foliage }),
    levelOf: (o) => levelOf(o, storeys),
    storeyOf: (f) => storeyOfItem(model, storeys, f),
  };
}

/** Every part the builders emit (or one layer's), before batching, with a foliage tier's parts when `foliage` is set; `slots`, `doors` and `movers` collect the replaceable things and exterior door refs. */
export function collectParts(model: HouseModel, only?: LayerId | readonly LayerId[], slots: Slot[] = [], doors: DoorRef[] = [], foliage?: FoliageTier, movers: Mover[] = []): Part[] {
  const ctx = { ...contextOf(model, foliage), slots, doors, movers };
  const wanted = only === undefined ? null : typeof only === 'string' ? [only] : only;
  // without a list every layer builds but the studio's base
  for (const [id, build] of BUILDERS) if (wanted ? wanted.includes(id) : id !== 'studio') ctx.built.push(...build(ctx));
  return ctx.built;
}

/** A model compiled for a theme's options: its class of each role, whether it draws decor and edges, and the kinds it replaces. */
export function compileScene(model: HouseModel, options: CompileOptions): CompiledScene {
  const started = performance.now();
  const bands = storeysOf(model).list.length, slots: Slot[] = [], doors: DoorRef[] = [], movers: Mover[] = [];
  const studio = options.stage === 'studio';
  const parts = collectParts(model, studio ? STUDIO_LAYERS : undefined, slots, doors, options.foliage, movers).filter((p) => options.tufts !== false || p.role !== 'tuft');
  const box = studio ? studioBox(parts) : null;
  const scene = batchParts(parts, bands, options, finishOf(model), slots, started, studio ? [] : lightAnchors(model), (model.rooms ?? []).length, doors, movers);
  return box ? { ...scene, studio: box } : scene;
}
