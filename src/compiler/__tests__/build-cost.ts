// A build's cost in calibration units: its CPU time over that of a fixed piece of work timed beside it, on the same
// thread. A slow or busy machine slows both, so the number holds where milliseconds swing several times over.

/**
 * One unit: the compiler's kind of work (vertices as objects, transforms into typed arrays, face normals, a map keyed
 * by position). It imports nothing, so no change to the code under test moves it. A change here moves every budget,
 * and so can a new V8.
 */
function unit(): number {
  let sink = 0;
  for (let mesh = 0; mesh < 120; mesh++) {
    const c = Math.cos(mesh), s = Math.sin(mesh);
    const points = Array.from({ length: 900 }, (_, i) => ({ x: Math.sin(i + mesh), y: Math.cos(i * 0.7), z: (i % 17) / 17 }));
    const position = new Float32Array(points.length * 3), normal = new Float32Array(points.length * 3);
    points.forEach((p, i) => position.set([c * p.x - s * p.z, p.y + 1, s * p.x + c * p.z], i * 3));
    const seen = new Map<string, number>();
    for (let t = 0; t < position.length; t += 9) {
      const ux = position[t + 3]! - position[t]!, uy = position[t + 4]! - position[t + 1]!, uz = position[t + 5]! - position[t + 2]!;
      const vx = position[t + 6]! - position[t]!, vy = position[t + 7]! - position[t + 1]!, vz = position[t + 8]! - position[t + 2]!;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, length = Math.hypot(nx, ny, nz) || 1;
      for (let k = t; k < t + 9; k += 3) {
        normal.set([nx / length, ny / length, nz / length], k);
        const key = `${position[k]!.toFixed(3)},${position[k + 1]!.toFixed(3)},${position[k + 2]!.toFixed(3)}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
    }
    sink += seen.size + normal[1]!;
  }
  return sink;
}

/**
 * This thread's CPU time of 4 runs of `work`, not the process's: the share the collector's helper threads add swings
 * with the load. 4 in one reading, because Windows counts CPU time in 15.6 ms steps.
 */
function cpuOfFour(work: () => unknown): number {
  const before = process.threadCpuUsage();
  for (let i = 0; i < 4; i++) work();
  const used = process.threadCpuUsage(before);
  return used.user + used.system;
}

/** The best of 7 warm samples of `build` over the best of 7 of the unit, taken in turns so a passing load reaches both. */
export function buildCost(build: () => unknown): number {
  build();
  unit();
  let bestBuild = Infinity, bestUnit = Infinity;
  for (let sample = 0; sample < 7; sample++) {
    bestBuild = Math.min(bestBuild, cpuOfFour(build));
    bestUnit = Math.min(bestUnit, cpuOfFour(unit));
  }
  return bestBuild / bestUnit;
}
