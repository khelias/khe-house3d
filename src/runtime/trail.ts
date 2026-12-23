// The trail: a dotted line over the floor from one place to the next, ending in a dot, drawn over the canvas
// and projected each frame like the markers. It shows with the roof lifted.
import { Vector3, type PerspectiveCamera } from 'three';
import { toScreen } from './frame.js';

export const TRAIL_STYLE = `.h3d-trail { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.h3d-trail path { fill: none; stroke: var(--h3d-trail, #0a6c80); stroke-width: var(--h3d-trail-width, 3.5px); stroke-linecap: round; stroke-dasharray: 0.5 9; }
.h3d-trail circle { fill: var(--h3d-trail, #0a6c80); stroke: #fff; stroke-width: 2.5px; }`;

type XY = { x: number; y: number };
const n = (v: number): string => v.toFixed(1);

/** An SVG path through the first and the last point, bending at the ones between. */
export function trailPath(p: readonly XY[]): string {
  if (p.length < 2) return '';
  let d = `M${n(p[0]!.x)} ${n(p[0]!.y)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i]!, b = p[i + 1]!, last = i === p.length - 2;
    d += `Q${n(a.x)} ${n(a.y)} ${n(last ? b.x : (a.x + b.x) / 2)} ${n(last ? b.y : (a.y + b.y) / 2)}`;
  }
  return p.length === 2 ? `${d}L${n(p[1]!.x)} ${n(p[1]!.y)}` : d;
}

export interface Trail {
  set(points: readonly (readonly [number, number, number])[] | null): void;
  /** Draws it for the camera now, `shown` from 0 (the roof is on) to 1. */
  frame(camera: PerspectiveCamera, width: number, height: number, shown: number): void;
}

export function createTrail(host: HTMLElement): Trail {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path'), dot = document.createElementNS(NS, 'circle');
  svg.setAttribute('class', 'h3d-trail');
  svg.setAttribute('aria-hidden', 'true');
  dot.setAttribute('r', '6');
  svg.append(path, dot);
  svg.style.display = 'none';
  host.prepend(svg);
  let points: readonly (readonly [number, number, number])[] = [];
  const v = new Vector3();
  return {
    set(next) { points = next ?? []; },
    frame(camera, width, height, shown) {
      const at = shown > 0 && points.length ? points.map((p) => toScreen(camera, p, width, height, v)) : [];
      // a point behind the camera has no place on the screen
      const ok = at.length > 0 && at.every((p) => p !== null);
      svg.style.display = ok ? '' : 'none';
      if (!ok) return;
      const seen = at as XY[], end = seen[seen.length - 1]!;
      svg.style.opacity = String(Math.min(1, shown));
      path.setAttribute('d', trailPath(seen));
      dot.setAttribute('cx', n(end.x));
      dot.setAttribute('cy', n(end.y));
    },
  };
}
