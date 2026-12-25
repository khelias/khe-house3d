// The ground layer (v1 house3d/scene/layers/ground.js): the lawn over the lot and the plane round it
// ('outside'), both leaving the pit of the storeys below the ground open, and with the high foliage
// tier the grass tufts along the edges of what stands on the lawn. No night or snow tint: those are a theme's.
import { PlaneGeometry, type BufferGeometry } from 'three';
import { flatShape } from '../shapes.js';
import { sink, type BuildContext, type LayerBuilder } from './context.js';
import { tuftGeometry, tuftPlaces } from './tufts.js';

/** The lawn at height `y`: the lot, the pit left open. */
export function lawnGeometry({ model, frame, pit }: Pick<BuildContext, 'model' | 'frame' | 'pit'>, y: number): BufferGeometry {
  const lot = model.site?.lot, [x0, z0, x1, z1] = frame.lotBox;
  return flatShape(lot && lot.length >= 3 ? lot : [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], pit).translate(0, y, 0);
}

/** The plane round the lot at height `y`, the pit left open; metre UVs. */
export function outsideGeometry({ frame, pit }: Pick<BuildContext, 'frame' | 'pit'>, y: number): BufferGeometry {
  const { ext, lotCx, lotCz } = frame, size = ext * 8;
  if (pit.length) {
    const h = size / 2, sx = lotCx - h, sz = lotCz - h;
    return flatShape([[sx, sz], [sx + size, sz], [sx + size, sz + size], [sx, sz + size]], pit).translate(0, y, 0);
  }
  const plane = new PlaneGeometry(size, size).rotateX(-Math.PI / 2), uv = plane.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size, uv.getY(i) * size);
  return plane.translate(lotCx, y, lotCz);
}

/** Where the lawn and the plane round it lie, under the floors and paving by enough not to flicker at a distance. */
export const LAWN_Y = -0.02, OUTSIDE_Y = -0.1;

export const buildGround: LayerBuilder = (ctx) => {
  const { model, pit, foliage } = ctx;
  const { parts, add } = sink('ground');
  add({ role: 'lawn', geometry: lawnGeometry(ctx, LAWN_Y), receive: true, tag: 'lawn' });
  add({ role: 'outside', geometry: outsideGeometry(ctx, OUTSIDE_Y), receive: true, tag: 'outside' });
  // the low tier draws none (v1: no tufts); a tuft receives the house's shadow and casts none
  if (foliage === 'high') add({ role: 'tuft', geometry: tuftGeometry(tuftPlaces(model, pit)), receive: true, season: 'summer', tag: 'tuft' });
  return parts;
};
