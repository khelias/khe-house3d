// The ground layer (house3d/scene/layers/ground.js): the lawn over the lot and the plane round it
// ('outside'), both leaving the pit of the storeys below the ground open, and with the high foliage
// tier the grass tufts along the edges of what stands on the lawn. No night or snow tint: those are a theme's.
import { PlaneGeometry } from 'three';
import { flatShape } from '../shapes.js';
import { sink, type LayerBuilder } from './context.js';
import { tuftGeometry, tuftPlaces } from './tufts.js';

export const buildGround: LayerBuilder = ({ model, frame, pit, foliage }) => {
  const { ext, lotCx, lotCz, lotBox } = frame;
  const { parts, add } = sink('ground');
  const lot = model.site?.lot;
  const [x0, z0, x1, z1] = lotBox;
  // under the floors and paving by enough not to flicker at a distance
  add({
    role: 'lawn',
    geometry: flatShape(lot && lot.length >= 3 ? lot : [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], pit).translate(0, -0.02, 0),
    receive: true,
    tag: 'lawn',
  });
  const size = ext * 8;
  let outside;
  if (pit.length) {
    const h = size / 2, sx = lotCx - h, sz = lotCz - h;
    outside = flatShape([[sx, sz], [sx + size, sz], [sx + size, sz + size], [sx, sz + size]], pit).translate(0, -0.1, 0);
  } else {
    // metre UVs
    const plane = new PlaneGeometry(size, size).rotateX(-Math.PI / 2), uv = plane.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size, uv.getY(i) * size);
    outside = plane.translate(lotCx, -0.1, lotCz);
  }
  add({ role: 'outside', geometry: outside, receive: true, tag: 'outside' });
  // the low tier draws none (v1: no tufts); a tuft receives the house's shadow and casts none
  if (foliage === 'high') add({ role: 'tuft', geometry: tuftGeometry(tuftPlaces(model, pit)), receive: true, tag: 'tuft' });
  return parts;
};
