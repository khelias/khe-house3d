// A performance budget a scene's counts are held to, so a milestone's geometry cannot grow unnoticed.

export interface SceneStats {
  drawCalls?: number;
  triangles?: number;
  geometries?: number;
  materials?: number;
  textures?: number;
  bytes?: number;
}
export type SceneLimits = SceneStats;

/** The limits a stat is over, one line each; empty when within the budget. */
export function sceneBudgetOverruns(stats: SceneStats, limits: SceneLimits): string[] {
  const out: string[] = [];
  for (const key of Object.keys(limits) as (keyof SceneStats)[]) {
    const limit = limits[key];
    if (limit === undefined) continue;
    const value = stats[key];
    if (value === undefined) out.push(`${key}: no value for a limit of ${limit}`);
    else if (value > limit) out.push(`${key}: ${value} is over the limit of ${limit}`);
  }
  return out;
}

/** Throws one error naming every stat over its limit, or one a limit has no value for. */
export function assertSceneBudget(stats: SceneStats, limits: SceneLimits): void {
  const over = sceneBudgetOverruns(stats, limits);
  if (over.length) throw new Error(`scene budget exceeded: ${over.join('; ')}`);
}
