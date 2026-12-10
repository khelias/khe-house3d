// Falling snow (v1 winter.js, flakes): 1,500 seeded flakes over the lot, falling 0.5 to 1 m/s with a small sway, white at 0.9 by day and
// 0.45 at night. It is the one thing the compiler does not build: a runtime mesh whose quads face the camera and fall in the vertex
// stage (the shader's `time`), so the CPU moves nothing. A viewer shows it in winter only, never with reduced motion, and keeps its
// frame loop drawing while it shows (a moving layer keeps the loop running, so only the opened view asks for it).
import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { attribute, cameraProjectionMatrix, fract, modelViewMatrix, sin, smoothstep, time, uniform, vec3, vec4 } from 'three/tsl';
import { mulberry } from '../compiler/index.js';

// v1's flakes are points of size 0.14, which three scales by half the viewport's height whatever the
// field of view, so at the viewer's 38 degrees they are 0.14 * tan(19 deg) = 0.048 m wide
export const FLAKES = 1500, FLAKE_MARGIN = 4, FLAKE_TOP = 12, FLAKE_SIZE = 0.048, FLAKE_FALL = [0.5, 1] as const, FLAKE_SWAY = 0.15, FLAKE_DAY = 0.9, FLAKE_NIGHT = 0.45;

export interface Snowfall {
  readonly mesh: Mesh;
  /** The night grade, 0 by day to 1 at night: the flakes dim from 0.9 to 0.45. */
  setNight(night: number): void;
  dispose(): void;
}

export function createSnowfall(lotBox: readonly [number, number, number, number]): Snowfall {
  const rand = mulberry(20261115), [x0, z0, x1, z1] = lotBox, box = [x0 - FLAKE_MARGIN, z0 - FLAKE_MARGIN, x1 + FLAKE_MARGIN, z1 + FLAKE_MARGIN] as const;
  const corner: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  const centre = new Float32Array(FLAKES * 6 * 3), speed = new Float32Array(FLAKES * 6), phase = new Float32Array(FLAKES * 6), edge = new Float32Array(FLAKES * 6 * 2);
  for (let i = 0; i < FLAKES; i++) {
    const c = [box[0] + rand() * (box[2] - box[0]), rand() * FLAKE_TOP, box[1] + rand() * (box[3] - box[1])], fall = FLAKE_FALL[0] + rand() * (FLAKE_FALL[1] - FLAKE_FALL[0]), ph = rand() * 2 * Math.PI;
    for (let k = 0; k < 6; k++) {
      const v = i * 6 + k;
      centre.set(c, v * 3);
      speed[v] = fall;
      phase[v] = ph;
      edge.set(corner[k]!, v * 2);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(centre.slice(), 3));
  geometry.setAttribute('centre', new BufferAttribute(centre, 3));
  geometry.setAttribute('speed', new BufferAttribute(speed, 1));
  geometry.setAttribute('phase', new BufferAttribute(phase, 1));
  geometry.setAttribute('corner', new BufferAttribute(edge, 2));
  const level = uniform(FLAKE_DAY);
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const c = attribute('centre', 'vec3'), v = attribute('speed', 'float'), ph = attribute('phase', 'float');
  // y falls at the flake's speed and wraps over FLAKE_TOP; x sways
  const y = fract(c.y.div(FLAKE_TOP).sub(time.mul(v).div(FLAKE_TOP))).mul(FLAKE_TOP);
  const at = vec3(c.x.add(sin(time.mul(0.8).add(ph)).mul(FLAKE_SWAY)), y, c.z);
  material.vertexNode = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(at, 1)).add(vec4(attribute('corner', 'vec2').mul(FLAKE_SIZE / 2), 0, 0)));
  // round, fading from near the middle out, as v1's sprite does
  material.opacityNode = level.mul(smoothstep(1, 0.25, attribute('corner', 'vec2').length()));
  const mesh = new Mesh(geometry, material);
  mesh.name = 'snowfall';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 6;
  return {
    mesh,
    setNight(night) { level.value = FLAKE_DAY + (FLAKE_NIGHT - FLAKE_DAY) * night; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
