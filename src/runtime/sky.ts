// Foto's sky and light by the sun's altitude, the season and the weather (v1 house3d/scene/photo.js): the dusk
// below DUSK_ALT (WINTER_DUSK in winter), above it the overcast panorama when the weather says so, or when it
// says nothing and it is winter, else the day. Under the overcast the sun is softer and the hemisphere gives more.
import type { SkyName } from '../materials/index.js';

/** What the viewer's `setSky` and `weather` option take: null follows the season. */
export type Weather = 'clear' | 'overcast';

const DUSK_ALT = 8, WINTER_DUSK = 0;
/** The sun's share under the overcast, and the hemisphere's under each sky: Foto's panorama lights the surfaces through the environment. */
export const OVERCAST_KEY = 0.55, CLEAR_HEMI = 0.15, OVERCAST_HEMI = 0.3;

const duskAlt = (winter: boolean): number => (winter ? WINTER_DUSK : DUSK_ALT);

/** The sky Foto draws: the dusk (whatever the weather) below the dusk altitude, then the weather's. */
export function fotoSky(alt: number, winter: boolean, weather?: Weather | null): SkyName {
  if (alt < duskAlt(winter)) return 'dusk';
  return needsOvercast(winter, weather) ? 'overcast' : 'day';
}

/** The light's shares for Foto at a sky: the sun's and the hemisphere's. */
export const fotoShares = (sky: SkyName): { key: number; hemi: number } => (sky === 'overcast' ? { key: OVERCAST_KEY, hemi: OVERCAST_HEMI } : { key: 1, hemi: CLEAR_HEMI });

/** Whether the overcast panorama can show in a season under a weather (at some sun altitude): then it is worth loading. */
export const needsOvercast = (winter: boolean, weather?: Weather | null): boolean => (weather ? weather === 'overcast' : winter);

/** What the late load needs of a theme (PhotoTheme). */
export interface SkyLoader<R> {
  hasSky(name: SkyName): boolean;
  loadSky(name: SkyName, renderer: R): Promise<boolean>;
}

/**
 * The overcast panorama, when it is wanted and not in hand: fetched on the theme, then `reapply` runs so the rig
 * swaps the haze's flat sky it drew meanwhile for the panorama. Resolves true when it reapplied.
 */
export async function loadOvercastLate<R>(theme: SkyLoader<R>, renderer: R, wanted: boolean, reapply: () => void): Promise<boolean> {
  if (!wanted || theme.hasSky('overcast')) return false;
  if (!(await theme.loadSky('overcast', renderer))) return false;
  reapply();
  return true;
}
