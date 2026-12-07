// Foto's skies (v1 house3d/scene/photo.js SKIES): HDR equirectangular panoramas, encoded -y_flip, with
// their sun at sunU across the image, horizon the median linear colour 0 to 3 degrees up, and clean
// the elevation in radians where a "puresky"'s smeared fill below ends. No imports: the haze script
// reads this file in Node.
export type SkyName = 'day' | 'dusk' | 'overcast';

export interface Sky {
  file: string;
  sunU: number;
  horizon: readonly [number, number, number];
  clean: number;
}

export const SKIES: Record<SkyName, Sky> = {
  day: { file: 'sky-day.ktx2', sunU: 0.5952, horizon: [0.3301, 0.3496, 0.4277], clean: 0.06 },
  dusk: { file: 'sky-dusk.ktx2', sunU: 0.605, horizon: [0.5938, 0.5664, 0.668], clean: 0.06 },
  overcast: { file: 'sky-winter.ktx2', sunU: 0.6206, horizon: [0.5352, 0.5391, 0.5352], clean: 0.06 },
};

/** Radians of azimuth the haze is blurred over. */
export const HAZE_WIDTH = 0.5;
/** Bins of the baked haze over a turn of azimuth. */
export const HAZE_BINS = 256;
