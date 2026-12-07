// Theme-agnostic counts of a compiled scene: a theme adds what it draws (`themeStats` in src/materials).
import type { Batch, CompileStats, EdgeBatch } from './types.js';

export function sceneStats(batches: readonly Batch[], edges: readonly EdgeBatch[], buildMs: number): CompileStats {
  let triangles = 0;
  for (const b of batches) triangles += b.geometry.attributes.position!.count / 3;
  return {
    fillBatches: batches.length,
    edgeBatches: edges.length,
    shadowBatches: batches.filter((b) => b.cast).length,
    triangles,
    classBands: new Set(batches.map((b) => `${b.class}|${b.band}`)).size,
    buildMs,
  };
}
