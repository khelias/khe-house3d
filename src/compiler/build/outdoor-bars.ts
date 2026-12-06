// A bar fence span or gate leaf in the world (v1 kit.bars() in a group moved to (x, 0, z) and turned
// by yaw round y): the geometries shapes.bars gives, baked.
import type { BufferGeometry } from 'three';
import { bars } from '../shapes.js';

export function placedBars(len: number, h: number, x: number, z: number, yaw: number): BufferGeometry[] {
  return bars(len, h).map((g) => g.rotateY(yaw).translate(x, 0, z));
}
