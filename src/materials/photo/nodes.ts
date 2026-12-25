// Foto's node functions: a detail photograph on a face's own plane, the graded lawn, and the baked
// horizon haze that the backdrop and the meadow's fog read with one tap.
import { Color, type Texture } from 'three';
import type { Node, UniformNode } from 'three/webgpu';
import {
  abs, atan, cameraViewMatrix, clamp, cross, dot, faceDirection, float, fract, mix, mx_noise_float, normalView, normalWorldGeometry,
  positionWorld, select, smoothstep, texture, transformDirection, uniform, uniformArray, uv, vec2, vec3,
} from 'three/tsl';
import type { Detail, Surface } from './details.js';
import { HAZE } from './generated/haze.js';
import { HAZE_BINS, SKIES, type SkyName } from './skies.js';

const LUMA = vec3(0.2126, 0.7152, 0.0722);
/** How strongly a detail's normal map bends the face (v1 DETAIL_NORMAL). */
const DETAIL_NORMAL = 0.5;

/** One over a photograph's mean: multiplies it back to the model's colour. */
const gainOf = (mean: readonly number[]): Node<'vec3'> => vec3(1 / mean[0]!, 1 / mean[1]!, 1 / mean[2]!);

/**
 * A detail photograph sampled in world space on the face's plane (v1 photo.js dressDetail): the level
 * line and the line of steepest rise from the face's normal, turned by the grain, the level line flipped
 * on a back face, so a wall's grain follows its boards and a roof's runs down its slope on any UVs.
 * `color` multiplies the surface's colour; `normal` is the view-space normal with the detail's map, when one is given.
 */
export function detailNodes(d: Detail, angleDeg: number, map: Texture, normalMap?: Texture): { color: Node<'vec3'>; normal?: Node<'vec3'> } {
  const n = normalWorldGeometry.normalize();
  const up = select(abs(n.y).greaterThan(0.999), vec3(0, 0, -1), vec3(0, 1, 0).sub(n.mul(n.y)).normalize());
  const level = cross(up, n).normalize();
  const a = (angleDeg * Math.PI) / 180, ax = Math.cos(a), ay = Math.sin(a);
  const x = dot(positionWorld, level).mul(faceDirection), y = dot(positionWorld, up);
  const at = vec2(x.mul(ax).add(y.mul(ay)), y.mul(ax).sub(x.mul(ay))).div(vec2(d.size[0], d.size[1]));
  const color = mix(vec3(1), texture(map, at).rgb.mul(gainOf(d.mean)), d.strength);
  if (!normalMap) return { color };
  const t = texture(normalMap, at).xyz.mul(2).sub(1);
  const L = transformDirection(level, cameraViewMatrix).mul(faceDirection), U = transformDirection(up, cameraViewMatrix);
  const T = L.mul(ax).add(U.mul(ay)), B = U.mul(ax).sub(L.mul(ay));
  const normal = T.mul(t.x.mul(DETAIL_NORMAL)).add(B.mul(t.y.mul(DETAIL_NORMAL))).add(normalView.mul(t.z)).normalize();
  return { color, normal };
}

// The lawn's grade (v1 LAWN_GRADE): a second turned sample blended by the mottle, dry and dark patches,
// less saturation and value, and at night toward a bluish grey.
const GRADE = {
  second: 0.43, offset: [0.17, 0.53], blend: 5,
  dry: { scale: 13, offset: 0.37, tint: [1.1, 1.0, 0.68], amount: 0.45 },
  dark: { scale: 2.1, offset: 0.71, amount: 0.8 },
  // v1's saturation 0.88 and value 0.85 sat under its tufts over the whole lawn (dark olive blades), which v2 does not draw (ADR-002 point 8):
  // the grade itself is deeper and greener to carry that look
  saturation: 1.15, value: 0.62, night: { grey: [0.8, 0.9, 1.05], toward: 0.4, darker: 0.4 },
} as const;
/** Päris's lawn mottle depth (v1 kit.js): its map runs from 1 - MOTTLE_DEPTH to 1. */
const MOTTLE_DEPTH = 0.16;

/**
 * The mottle's depth at p, 0 to 1, in place of v1's mottle texture (which was CPU value noise, one map
 * per repeat): MaterialX noise at a few cells per repeat, stretched to reach both ends.
 */
const mottle = (p: Node<'vec2'>): Node<'float'> => clamp(mx_noise_float(vec3(p.mul(4), 0)).mul(0.7).add(0.5), 0, 1);

/** The lawn's colour from its photograph on uv x repeat, graded (v1 lawnMapGlsl), with the night grade. */
export function lawnColor(map: Texture, s: Surface, night: UniformNode<'float', number>): Node<'vec3'> {
  const p = uv().mul(s.repeat);
  const turned = vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).mul(GRADE.second).add(vec2(...GRADE.offset));
  const blend = smoothstep(0.3, 0.7, mottle(p.div(GRADE.blend)));
  let c: Node<'vec3'> = mix(texture(map, p).rgb, texture(map, turned).rgb, blend);
  c = c.mul(float(1).sub(mottle(p.div(s.mottle ?? 1)).mul(MOTTLE_DEPTH)));
  const dry = smoothstep(0.5, 0.9, mottle(p.div(GRADE.dry.scale).add(GRADE.dry.offset)));
  c = c.mul(mix(vec3(1), vec3(...GRADE.dry.tint), dry.mul(GRADE.dry.amount)));
  const dark = smoothstep(0.45, 0.85, mottle(p.div(GRADE.dark.scale).add(GRADE.dark.offset)));
  c = c.mul(mix(float(1), float(GRADE.dark.amount), dark));
  c = mix(vec3(dot(c, LUMA)), c, GRADE.saturation).mul(GRADE.value);
  return lawnNight(c, night);
}

/** The lawn's night grade: toward a bluish grey and darker (v1 LAWN_GRADE.night), shared by the grass tufts. */
export function lawnNight(c: Node<'vec3'>, night: UniformNode<'float', number>): Node<'vec3'> {
  const g = GRADE.night;
  return mix(c, vec3(...g.grey).mul(dot(c, LUMA)), night.mul(g.toward)).mul(float(1).sub(night.mul(g.darker)));
}

/** The meadow past the lot: its photograph on uv x repeat under Päris's mottle, in its tint. */
export function meadowColor(map: Texture, s: Surface): Node<'vec3'> {
  const p = uv().mul(s.repeat), tint = new Color(s.tint ?? '#ffffff');
  return texture(map, p).rgb.mul(float(1).sub(mottle(p.div(s.mottle ?? 1)).mul(MOTTLE_DEPTH))).mul(vec3(tint.r, tint.g, tint.b));
}

/**
 * The horizon haze: per sky HAZE_BINS bins of azimuth baked from the panorama just above its clean
 * edge (scripts/house3d-haze.mjs). `turn` is the sky's turn to the sun in radians (the azimuth
 * atan2(z, x) + turn reads the panorama's own), `intensity` the sky's light, `clean` the edge's
 * elevation in radians, where the backdrop has faded out.
 */
export class Haze {
  readonly turn = uniform(0);
  readonly intensity = uniform(1);
  readonly clean = uniform(SKIES.day.clean);
  private readonly bins = Array.from({ length: HAZE_BINS }, () => new Color());
  private readonly lut = uniformArray(this.bins, 'color');

  constructor(sky: SkyName = 'day') {
    this.setSky(sky);
  }

  setSky(sky: SkyName): void {
    const lut = HAZE[sky];
    this.bins.forEach((c, i) => c.setRGB(lut[i * 3]!, lut[i * 3 + 1]!, lut[i * 3 + 2]!));
    this.clean.value = SKIES[sky].clean;
  }

  /** The median bin of the sky in use, per channel: its haze colour without the sun's glow. */
  median(): Color {
    const mid = (k: 'r' | 'g' | 'b'): number => this.bins.map((c) => c[k]).sort((a, b) => a - b)[HAZE_BINS >> 1]!;
    return new Color(mid('r'), mid('g'), mid('b'));
  }

  /** The haze toward a world direction (need not be normalised), in the sky's light. */
  at(dir: Node<'vec3'>): Node<'vec3'> {
    const u = fract(atan(dir.z, dir.x).add(this.turn).div(2 * Math.PI).add(0.5));
    const bin = this.lut.element(u.mul(HAZE_BINS).floor().min(HAZE_BINS - 1).toInt()) as unknown as Node<'vec3'>;
    return bin.mul(this.intensity);
  }
}
