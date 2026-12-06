// The scene compiler: a house model in, a few dozen merged batches out. Renderer- and
// theme-agnostic; a theme (src/materials) dresses the roles.
import type { HouseModel } from '../core/index.js';
import { levelOf, modelFrame, pitOf, storeyOfItem, storeysOf } from '../core/index.js';
import { batchParts } from './batch.js';
import type { BuildContext } from './build/context.js';
import { finishOf } from './finish.js';
import { BUILDERS } from './layers.js';
import type { CompiledScene, LayerId, Part } from './types.js';

export * from './types.js';
export { batchParts, EDGE_THRESHOLD_DEG } from './batch.js';
export { sceneStats } from './stats.js';
export { finishOf, type Finish } from './finish.js';
export type { BuildContext, LayerBuilder } from './build/context.js';

export function contextOf(model: HouseModel): BuildContext {
  const { roof, frame } = modelFrame(model);
  const storeys = storeysOf(model);
  return {
    model, frame, roof, ceiling: model.ceiling, storeys, pit: pitOf(model, storeys), finish: finishOf(model),
    levelOf: (o) => levelOf(o, storeys),
    storeyOf: (f) => storeyOfItem(model, storeys, f),
  };
}

/** Every part the builders emit (or one layer's), before batching. */
export function collectParts(model: HouseModel, only?: LayerId): Part[] {
  const ctx = contextOf(model);
  return BUILDERS.filter(([id]) => only === undefined || id === only).flatMap(([, build]) => build(ctx));
}

export function compileScene(model: HouseModel): CompiledScene {
  const started = performance.now();
  const bands = storeysOf(model).list.length;
  return batchParts(collectParts(model), bands, started);
}
