// Theme-agnostic counts of a compiled scene: a theme adds what it draws (`themeStats` in src/materials).
import { inSeason, type Batch, type CompileStats, type EdgeBatch, type Season } from './types.js';

/** The counts of one season's draw: the batches of the other season (a crown's cards or a bare crown's twigs) are left out. */
export function sceneStats(all: readonly Batch[], edges: readonly EdgeBatch[], buildMs: number, season: Season = 'summer'): CompileStats {
  const batches = all.filter((b) => inSeason(b, season));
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
