// The winter layer (v1 scene/layers/winter.js): the snow and the Christmas lights, drawn by a lit theme in winter only.
import { sink, type LayerBuilder } from './context.js';
import { buildFestive } from './winter-lights.js';
import { buildSnow } from './winter-snow.js';

export const buildWinter: LayerBuilder = (ctx) => {
  const { parts, add } = sink('winter');
  buildSnow(ctx, add);
  buildFestive(ctx, add);
  return parts;
};
